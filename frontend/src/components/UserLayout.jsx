import { api } from "../api/client";
import PullToRefreshMain from "./PullToRefreshMain";
import { NAVIGATION_BREAKPOINT } from "../styles/breakpoints";
import { useState, useEffect, useCallback } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import Toast from "./Toast";
import UserSidebar from "./UserSidebar";
import BottomTabBar from "./BottomTabBar";
import AppHeader from "./AppHeader";
import ChatbotWidget from "./ChatbotWidget";
import { useAuthContext } from "../pages/Contexts/AuthContext";
import { useNotifications } from "../pages/Contexts/NotificationContext";
import { useOfflineQueue } from "../hooks/useOfflineQueue";
import { invalidateReportsCache } from "../hooks/useReports";
import CreateReport from "../pages/Inside-App-User/CreateReport";
import "./UserLayout.css";

function UserLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => window.innerWidth < NAVIGATION_BREAKPOINT);
  const [toasts, setToasts] = useState([]);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [queuedReviewOpen, setQueuedReviewOpen] = useState(false);
  const navigate = useNavigate();

  const { user } = useAuthContext();
  const [announcement, setAnnouncement] = useState("");
  const citizenId = user?.public_id ?? user?.id;
  useEffect(() => {
    if (!citizenId) return;
    let sequence = 0;
    const refresh = async () => {
      if (document.hidden) return;
      const request = ++sequence;
      const result = await api.get("/settings/announcement", { cache: "no-store" });
      if (request === sequence && result.success) setAnnouncement(result.data.message);
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      sequence++;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [citizenId]);
  const { liveNotification, openNotification } = useNotifications();
  const { confirmationItems } = useOfflineQueue({
    userId: user?.public_id ?? user?.id,
    onResult: ({ success }) => { if (success) invalidateReportsCache(); },
  });

  const [lastNotification, setLastNotification] = useState(null);
  if (liveNotification && lastNotification !== liveNotification) {
    setLastNotification(liveNotification);
    setToasts(prev => [...prev, { ...liveNotification, toastKey: (prev.at(-1)?.toastKey ?? 0) + 1 }]);
  }

  const dismissToast = id => setToasts(prev => prev.filter(toast => toast.toastKey !== id));

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < NAVIGATION_BREAKPOINT;
      if (mobile) {
        setIsCollapsed(true);
        setIsSidebarOpen(false);
      } else {
        setIsCollapsed(false);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const toggleSidebar  = useCallback(() => setIsSidebarOpen(prev => !prev), []);
  const closeSidebar   = useCallback(() => setIsSidebarOpen(false), []);
  const toggleCollapse = useCallback(() => setIsCollapsed(prev => !prev), []);

  // Lock body scroll when sidebar drawer is open (matches admin/contractor behaviour)
  useEffect(() => {
    document.body.style.overflow = isSidebarOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isSidebarOpen]);

return (
    <div className="user-layout">
      <UserSidebar 
        isOpen={isSidebarOpen}
        onClose={closeSidebar}
        isCollapsed={isCollapsed}
        onToggleCollapse={toggleCollapse}
        onReportModalChange={setIsReportModalOpen}
      />

      <AppHeader 
        onMenuClick={toggleSidebar}
        isCollapsed={isCollapsed}
        isSidebarOpen={isSidebarOpen}
      />

      <PullToRefreshMain className={`user-main-content ${isCollapsed ? 'collapsed' : ''}`}>
        {announcement && (
          <section className="nearby-queue" aria-label="System announcement" role="status">
            <strong>What's new</strong>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{announcement}</p>
          </section>
        )}
        {confirmationItems.length > 0 && (
          <section className="nearby-queue nearby-queue-item" aria-label="Queued reports needing confirmation">
            <strong>Queued reports · Needs confirmation ({confirmationItems.length})</strong>
            <button type="button" className="btn-modal-secondary" onClick={() => setQueuedReviewOpen(true)}>
              Review queued reports
            </button>
          </section>
        )}
        <Outlet />
      </PullToRefreshMain>
      {queuedReviewOpen && <CreateReport reviewQueued onClose={() => setQueuedReviewOpen(false)} />}

      {isSidebarOpen && <div className="sidebar-backdrop" onClick={closeSidebar} />}

      <BottomTabBar 
      onOpenMore={toggleSidebar} 
      onReportModalChange={setIsReportModalOpen}
      />

      {toasts.length > 0 && (
        <div className="notif-toast-stack">
          {toasts.map(t => (
            <Toast key={t.toastKey} id={t.toastKey} type={t.type} onDismiss={dismissToast}
              action={{ label: "View update", onClick: () => {
                dismissToast(t.toastKey);
                if (!openNotification(t)) navigate("/dashboard/notifications");
              } }}>
              <strong>{t.title}</strong><br />{t.message}
            </Toast>
          ))}
        </div>
      )}

      {!isSidebarOpen && !isReportModalOpen && (
        <ChatbotWidget
          userName={user?.full_name || user?.name || null}
          pendingReportCount={user?.pending_reports_count ?? null}
        />
      )}
    </div>
  );
}

export default UserLayout;
