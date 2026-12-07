import PullToRefreshMain from "./PullToRefreshMain";
import { NAVIGATION_BREAKPOINT } from "../styles/breakpoints";
import { useState, useEffect, useCallback } from "react";
import { Outlet } from "react-router-dom";
import AdminSidebar from "./AdminSidebar";
import AdminHeader from "./AdminHeader";
import "./AdminLayout.css";

function AdminLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => window.innerWidth < NAVIGATION_BREAKPOINT);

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

  /* Lock body scroll while mobile sidebar is open */
  useEffect(() => {
    document.body.style.overflow = isSidebarOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isSidebarOpen]);

  const toggleSidebar  = useCallback(() => setIsSidebarOpen(prev => !prev), []);
  const closeSidebar   = useCallback(() => setIsSidebarOpen(false), []);
  const toggleCollapse = useCallback(() => setIsCollapsed(prev => !prev), []);

  return (
    <div className="admin-layout">
      <AdminSidebar
        isOpen={isSidebarOpen}
        onClose={closeSidebar}
        isCollapsed={isCollapsed}
        onToggleCollapse={toggleCollapse}
      />

      <AdminHeader
        onMenuClick={toggleSidebar}
        isSidebarOpen={isSidebarOpen}
        isCollapsed={isCollapsed}
      />

      <PullToRefreshMain className={`admin-main-content ${isCollapsed ? "collapsed" : ""}`}>
        <Outlet />
      </PullToRefreshMain>

      {isSidebarOpen && (
        <div className="sidebar-backdrop" onClick={closeSidebar} aria-hidden="true" />
      )}
    </div>
  );
}

export default AdminLayout;