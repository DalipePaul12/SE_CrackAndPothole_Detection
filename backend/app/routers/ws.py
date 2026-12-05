import asyncio
import logging
from collections import defaultdict

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.security import HTTPAuthorizationCredentials
from app.db.session import AsyncSessionLocal
from app.middleware.auth_middleware import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(tags=["WebSocket"])


class ConnectionManager:
    def __init__(self):
        self._connections = defaultdict(set)

    def connect(self, websocket, channel):
        self._connections[channel].add(websocket)

    def disconnect(self, websocket, channel):
        sockets = self._connections.get(channel)
        if sockets is not None:
            sockets.discard(websocket)
            if not sockets:
                self._connections.pop(channel, None)

    async def send_to_user(self, user_id, data, *, role):
        channel = (user_id, role)
        for socket in tuple(self._connections.get(channel, ())):
            try:
                await socket.send_json(data)
            except Exception:
                self.disconnect(socket, channel)
                logger.warning("Removed failed notification socket for user %s", user_id)

    @property
    def active_user_count(self):
        return len({user_id for user_id, _ in self._connections})


manager = ConnectionManager()


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    try:
        message = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        token = message.get("token") if isinstance(message, dict) and message.get("type") == "auth" else None
        if not isinstance(token, str) or not token:
            raise ValueError("Missing access token")
        async with AsyncSessionLocal() as db:
            user = await get_current_user(HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db)
            channel = (user.id, user.role.value)
    except asyncio.TimeoutError:
        await websocket.close(code=4002)
        return
    except WebSocketDisconnect:
        return
    except (HTTPException, ValueError):
        await websocket.close(code=4001)
        return
    except Exception:
        logger.exception("WebSocket authentication failed")
        await websocket.close(code=1011)
        return

    manager.connect(websocket, channel)
    try:
        await websocket.send_json({"event": "connected"})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect(websocket, channel)
