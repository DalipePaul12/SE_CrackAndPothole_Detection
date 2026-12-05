import { useCallback, useEffect, useRef, useState } from "react";
import { useWebSocket } from "./useWebSocket";
import {
  deleteNotification,
  getNotificationCount,
  getNotifications,
  markAllAsRead as markAllAsReadApi,
  markAsRead as markAsReadApi,
} from "../api/notifications";

export function useNotifications(active, token) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(active);
  const [error, setError] = useState(null);
  const [liveNotification, setLiveNotification] = useState(null);
  const latestRequest = useRef(0);

  const refetch = useCallback(async () => {
    if (!active) return;
    const request = ++latestRequest.current;

    try {
      const [list, count] = await Promise.all([getNotifications(), getNotificationCount()]);
      if (request !== latestRequest.current) return;
      if (count.success) setUnreadCount(count.data.unread_count);
      if (list.success) setNotifications(list.data);
      setError(list.success ? null : list.error);
    } catch {
      if (request === latestRequest.current) setError("Failed to load notifications.");
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [active]);

  const handleMessage = useCallback((data) => {
    if (data.event !== "notification") return;

    setNotifications((previous) => (
      previous.some((notice) => notice.id === data.id) ? previous : [data, ...previous]
    ));
    setLiveNotification(data);
    void refetch();
  }, [refetch]);

  const { connected: wsConnected } = useWebSocket(handleMessage, active, token);

  useEffect(() => {
    if (!active) return;
    void refetch();
    const interval = setInterval(refetch, wsConnected ? 60_000 : 20_000);
    window.addEventListener("focus", refetch);
    return () => {
      latestRequest.current += 1;
      clearInterval(interval);
      window.removeEventListener("focus", refetch);
    };
  }, [active, refetch, wsConnected]);

  const change = useCallback(async (action, ...args) => {
    if (!active) return false;
    const result = await action(...args);
    if (result.success) await refetch();
    return result.success;
  }, [active, refetch]);

  const markAsRead = useCallback((id) => change(markAsReadApi, id), [change]);

  return {
    notifications, unreadCount, loading, error, liveNotification, wsConnected,
    markAsRead,
    markAllAsRead: () => change(markAllAsReadApi),
    remove: (id) => change(deleteNotification, id),
    refetch,
  };
}
