import { createContext, useContext, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useNotifications as useInbox } from "../../hooks/useNotifications";
import { notificationTarget } from "../../utils/notificationTarget";
import { useAuthContext } from "./AuthContext";

const NotificationContext = createContext(null);

function InboxProvider({ children, active, role, token }) {
  const inbox = useInbox(active, token);
  const { markAsRead } = inbox;
  const navigate = useNavigate();
  const { search } = useLocation();
  const notificationId = new URLSearchParams(search).get("notification_id");

  useEffect(() => {
    if (active && /^[1-9][0-9]*$/.test(notificationId ?? "")) {
      void markAsRead(notificationId);
    }
  }, [active, markAsRead, notificationId]);

  function openNotification(notification) {
    const path = notificationTarget(notification.target_path, role);
    if (path) navigate(path);
    else if (!notification.is_read) void markAsRead(notification.id);
    return Boolean(path);
  }

  return (
    <NotificationContext.Provider value={{ ...inbox, openNotification }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function NotificationProvider({ children }) {
  const { isAuthenticated, isLoading, user, token } = useAuthContext();
  const active = isAuthenticated && !isLoading;
  const key = active ? [user.public_id ?? user.id, user.role].join(":") : "guest";

  return (
    <InboxProvider key={key} active={active} role={user?.role} token={token}>
      {children}
    </InboxProvider>
  );
}

export function useNotificationContext() {
  const context = useContext(NotificationContext);
  if (!context) throw new Error("NotificationProvider is required.");
  return context;
}

export { useNotificationContext as useNotifications };
