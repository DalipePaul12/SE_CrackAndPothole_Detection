import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from starlette.websockets import WebSocketDisconnect

from app.api.v1 import notifications
from app.db.base import Base
from app.models.enums import NotificationType, UserRole
from app.models.notification import Notification
from app.models.project import Project
from app.models.repair_tracking import ReportFollow
from app.models.report import Report
from app.models.user import User
from app.routers import ws
from app.services import email_service
from app.services import notification_service as service


class TestSessionAdapter:
    __test__ = False

    def __init__(self, session):
        self.session = session
        for method in ("execute", "scalar", "scalars", "get", "flush", "commit", "refresh", "delete"):
            setattr(self, method, AsyncMock(wraps=getattr(session, method)))
        self.add = session.add

    def begin_nested(self):
        from contextlib import asynccontextmanager

        @asynccontextmanager
        async def savepoint():
            with self.session.begin_nested():
                yield

        return savepoint()


@pytest.fixture
def database(monkeypatch):
    from contextlib import asynccontextmanager

    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        for index, role in enumerate((
            UserRole.citizen, UserRole.admin, UserRole.contractor, UserRole.contractor,
            UserRole.citizen, UserRole.contractor, UserRole.superadmin,
        ), 1):
            db.add(User(id=index, email=f"account{index}@example.test", role=role,
                        hashed_password="unused", is_active=index != 6))
        db.add(Report(id=11, owner_id=1, latitude=14.66, longitude=120.96))
        db.add(Project(id=21, report_id=11, assigned_admin_id=2, contractor_id=3))
        db.add_all([ReportFollow(report_id=11, user_id=1), ReportFollow(report_id=11, user_id=5)])
        db.commit()

    @asynccontextmanager
    async def session():
        with Session(engine, expire_on_commit=False) as db:
            yield TestSessionAdapter(db)

    monkeypatch.setattr(service, "AsyncSessionLocal", session)
    monkeypatch.setattr(ws, "AsyncSessionLocal", session)
    yield session
    engine.dispose()


@pytest.fixture
def client(database, monkeypatch):
    app = FastAPI()
    app.include_router(notifications.router)
    app.include_router(ws.router)
    monkeypatch.setattr(notifications, "deliver_batch", AsyncMock())

    async def db_dependency():
        async with database() as db:
            yield db

    async def current_user(account: int = 1):
        async with database() as db:
            return await db.get(User, account)

    async def admin(account: int = 1):
        user = await current_user(account)
        if user.role not in service.STAFF:
            raise HTTPException(403)
        return user

    app.dependency_overrides.update({
        notifications.get_db: db_dependency,
        notifications.get_current_user: current_user,
        notifications.require_admin: admin,
    })
    return TestClient(app)


def test_inbox_isolated_by_id_and_role(client, database):
    async def seed():
        async with database() as db:
            ids = {}
            for user_id in (1, 2, 3, 4, 7):
                record = await service.notify(db, user_id=user_id, title="Update", message="Example")
                ids[user_id] = record.id
            db.add(Notification(user_id=1, recipient_role="admin", title="Old staff inbox", message="Hidden"))
            await db.commit()
            return ids

    ids = asyncio.run(seed())
    for account in (1, 2, 3, 4, 7):
        params = {"account": account}
        assert [item["id"] for item in client.get("/notifications", params=params).json()] == [ids[account]]
        assert client.get("/notifications/count", params=params).json() == {"unread_count": 1, "total_count": 1}
        for other in set(ids) - {account}:
            assert client.patch(f"/notifications/{ids[other]}/read", params=params).status_code == 404
            assert client.delete(f"/notifications/{ids[other]}", params=params).status_code == 404

    assert client.patch("/notifications/read-all", params={"account": 1}).status_code == 200
    assert client.get("/notifications/count").json()["unread_count"] == 0
    assert client.get("/notifications/count", params={"account": 2}).json()["unread_count"] == 1
    assert client.delete("/notifications/clear-all", params={"account": 1}).status_code == 204
    assert client.get("/notifications/count", params={"account": 3}).json()["total_count"] == 1


def test_manual_send_requires_admin_and_one_audience(client):
    data = {"title": "Update", "message": "Example", "role": "contractor", "event_key": "one"}
    assert client.post("/notifications/send", json=data).status_code == 403
    params = {"account": 2}
    assert client.post("/notifications/send", params=params, json=data | {"user_id": 1}).status_code == 422
    assert client.post("/notifications/send", params=params, json=data).json()["count"] == 2
    assert client.post("/notifications/send", params=params, json=data).json()["count"] == 0
    assert client.get("/notifications/count").json()["total_count"] == 0
    assert client.get("/notifications/count", params={"account": 3}).json()["total_count"] == 1


@pytest.mark.parametrize(("event", "options", "expected"), [
    ("report status", {}, {1, 2, 3, 5}),
    ("report deleted", {"deleted": True}, {1, 2, 3, 5}),
    ("project created", {}, {1, 2, 3, 5}),
    ("project progress", {}, {1, 2, 3, 5}),
    ("contractor assigned", {}, {1, 2, 3, 5}),
    ("contractor reassigned", {"previous_contractor_id": 4}, {1, 2, 3, 4, 5}),
    ("contractor completion proof", {}, {1, 2, 3, 5}),
    ("project removed", {"project_removed": True}, {1, 2, 3, 5}),
])
def test_report_project_recipients(database, event, options, expected):
    async def check():
        async with database() as db:
            tasks = BackgroundTasks()
            await service.queue_report_event(db, tasks, await db.get(Report, 11),
                                             title=event, message=event, **options)
            [task] = tasks.tasks
            [audience] = task.args
            assert {item["user_id"] for item in audience} == expected
            assert len({item["event_key"] for item in audience}) == 1
            if 4 in expected:
                assert not next(item for item in audience if item["user_id"] == 4)["project_access"]

    asyncio.run(check())


@pytest.mark.parametrize(("actor", "recipients"), [(1, {2, 3}), (2, {1, 3}), (3, {1, 2})])
def test_comments_notify_other_participants(database, actor, recipients):
    async def check():
        async with database() as db:
            tasks = BackgroundTasks()
            await service.queue_comment_event(db, tasks, await db.get(Report, 11),
                                              SimpleNamespace(id=55), SimpleNamespace(id=actor))
            [task] = tasks.tasks
            [audience] = task.args
            assert {item["user_id"] for item in audience} == recipients
            assert all(item["event_key"] == "comment:55" for item in audience)

    asyncio.run(check())


def test_delivery_dedup_retry_and_recipient_preferences(database, monkeypatch):
    sender = AsyncMock(side_effect=[RuntimeError("temporary SMTP failure"), None])
    push = AsyncMock()
    monkeypatch.setattr(email_service, "send_notification_email", sender)
    monkeypatch.setattr(ws.manager, "send_to_user", push)
    monkeypatch.setattr(service.settings, "FRONTEND_URL", "https://app.example.test/")

    async def check():
        async with database() as db:
            contractor = await db.get(User, 3)
            contractor.email_alerts = False
            contractor.push_alerts = False
            await db.commit()

        event = dict(title="New comment", message="A report was updated.", report_id=11,
                     project_id=21, type=NotificationType.comment, event_key="comment:71")
        await service.notify_many_background([dict(event, user_id=account) for account in (1, 3, 6)])
        await service.notify_background(user_id=1, **event)
        async with database() as db:
            notices = {notice.user_id: notice for notice in await db.scalars(select(Notification))}
            assert set(notices) == {1, 3}
            assert notices[1].email_status == "sent"
            assert notices[3].email_status == "skipped"
            assert sender.await_count == 2
            args = sender.await_args.kwargs
            assert args["email"] == "account1@example.test"
            parsed = urlsplit(args["update_url"])
            assert parsed.netloc == "app.example.test"
            assert parsed.path == "/dashboard/submissions"
            assert parse_qs(parsed.query) == {
                "notification_id": [str(notices[1].id)], "report_id": ["11"], "tab": ["messages"],
            }
            assert push.await_count == 1
            assert push.await_args.kwargs["role"] == "citizen"

    asyncio.run(check())


def test_role_change_and_deleted_target(database, monkeypatch):
    monkeypatch.setattr(service, "deliver_batch", AsyncMock())

    async def check():
        async with database() as db:
            user = await db.get(User, 1)
            user.role = UserRole.contractor
            await db.commit()
        await service.notify_background(user_id=1, recipient_role=UserRole.contractor,
                                        title="Role updated", message="Your role changed.")
        async with database() as db:
            notice = await db.scalar(select(Notification))
            assert notice.recipient_role == "contractor"
            assert notice.target_path.startswith("/contractorpanel/notifications?")
            notice = await service.notify(db, user_id=2, title="Report removed", message="Removed",
                                          report_id=11, project_id=21, deleted=True)
            assert notice.report_id is None and notice.subject_report_id == 11
            assert urlsplit(notice.target_path).path == "/adminpanel/reports"

    asyncio.run(check())


@pytest.mark.parametrize(("role", "project", "path"), [
    (UserRole.contractor, 21, "/contractorpanel/projects/21"),
    (UserRole.contractor, None, "/contractorpanel/notifications"),
    (UserRole.admin, 21, "/adminpanel/reports"),
    (UserRole.superadmin, 21, "/adminpanel/reports"),
    (UserRole.citizen, 21, "/dashboard/submissions"),
])
def test_deep_link_targets(role, project, path):
    target = urlsplit(service.target_path(role, 9, 11, project))
    assert target.path == path
    assert parse_qs(target.query)["notification_id"] == ["9"]


def test_websocket_rejects_bad_token_and_only_registers_own_channel(client, monkeypatch):
    async def authenticate(credentials, _db):
        if credentials.credentials != "known-token":
            raise HTTPException(401)
        return SimpleNamespace(id=3, role=UserRole.contractor)

    monkeypatch.setattr(ws, "get_current_user", authenticate)
    manager = ws.ConnectionManager()
    monkeypatch.setattr(ws, "manager", manager)
    with pytest.raises(WebSocketDisconnect) as rejected:
        with client.websocket_connect("/ws") as socket:
            socket.send_json({"type": "auth", "token": "bad-token", "user_id": 1})
            socket.receive_json()
    assert rejected.value.code == 4001
    assert not manager._connections

    with client.websocket_connect("/ws") as socket:
        socket.send_json({"type": "auth", "token": "known-token", "user_id": 1, "role": "admin"})
        assert socket.receive_json() == {"event": "connected"}
        assert set(manager._connections) == {(3, "contractor")}
