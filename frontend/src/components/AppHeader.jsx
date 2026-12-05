import "./AppHeader.css";
import { Bell, Menu, X } from "lucide-react";
import { Link } from "react-router-dom";

import { useNotifications } from "../pages/Contexts/NotificationContext";

function AppHeader({ onMenuClick, isCollapsed, isSidebarOpen }) {
  const { unreadCount } = useNotifications();

  return (
    <header className={`app-header ${isCollapsed ? "collapsed" : ""}`}>
      {/* LEFT — hamburger + title */}
      <div className="app-header-left">
        <button className="burger-btn" onClick={onMenuClick} aria-label="Toggle sidebar">
          {isSidebarOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
        <Link to="/dashboard" className="app-header-title-link">
          <h2>Snap2Fix</h2>
        </Link>
      </div>

      <div className="app-header-right">
        <Link className="app-header-alerts" to="/dashboard/notifications"
          aria-label={unreadCount ? "Notifications, " + unreadCount + " unread" : "Notifications"}>
          <Bell size={20} aria-hidden="true" />
          {unreadCount > 0 && <span aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span>}
        </Link>
      </div>
    </header>
  );
}

export default AppHeader;