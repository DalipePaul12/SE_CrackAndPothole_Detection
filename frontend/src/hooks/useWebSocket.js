import { useEffect, useRef, useState } from "react";
import { BASE_URL } from "../api/client";

function socketUrl() {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  const url = new URL("/ws", BASE_URL ? new URL(BASE_URL, window.location.origin) : window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

export function useWebSocket(onMessage, active, token) {
  const handler = useRef(onMessage);
  const [connectedToken, setConnectedToken] = useState(null);

  useEffect(() => {
    handler.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    if (!active || !token) return;
    let socket;
    let timer;
    let disposed = false;
    let retries = 0;

    const connect = () => {
      socket = new WebSocket(socketUrl());
      socket.onopen = () => socket.send(JSON.stringify({ type: "auth", token }));
      socket.onmessage = (event) => {
        if (disposed) return;
        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        if (data?.event === "connected") {
          retries = 0;
          setConnectedToken(token);
        } else if (data?.event) {
          handler.current(data);
        }
      };
      socket.onclose = (event) => {
        if (disposed) return;
        setConnectedToken(null);
        if (event.code !== 1000 && event.code !== 1008 && event.code < 4000) {
          retries += 1;
          timer = setTimeout(connect, Math.min(2000 * retries, 30_000));
        }
      };
      socket.onerror = () => socket.close();
    };

    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [active, token]);

  return { connected: active && Boolean(token) && token === connectedToken };
}
