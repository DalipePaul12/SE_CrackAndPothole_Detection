import { invalidate, reportGroups } from "../api/requestCache";
import { useCacheRevision } from "./useCacheRevision";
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
  const version = useCacheRevision("notifications");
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
    invalidate("notifications", ...(data.report_id || data.subject_report_id || data.project_id ? reportGroups : []));
  }, []);

  const { connected: wsConnected } = useWebSocket(handleMessage, active, token);

  useEffect(() => {
    if (!active) return;
    void refetch();
    return () => {
      latestRequest.current += 1;
    };
  }, [active, refetch, version]);

  const change = useCallback(async (action, ...args) => {
    if (!active) return false;
    const result = await action(...args);
    return result.success;
  }, [active]);

  const markAsRead = useCallback((id) => change(markAsReadApi, id), [change]);

  return {
    notifications, unreadCount, loading, error, liveNotification, wsConnected,
    markAsRead,
    markAllAsRead: () => change(markAllAsReadApi),
    remove: (id) => change(deleteNotification, id),
    refetch: () => invalidate("notifications"),
  };
}
