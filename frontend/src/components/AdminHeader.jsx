import { Link } from "react-router-dom";
import { Menu, X } from "lucide-react";
import "./AdminHeader.css";

export default function AdminHeader({ title = "Admin Panel", onMenuClick, isCollapsed, isSidebarOpen }) {
  return (
    <header className={`admin-header${isCollapsed ? " collapsed" : ""}`}>
      {/* LEFT — hamburger + title */}
      <div className="admin-header-left">
        {onMenuClick && (
          <button
            className="ah-hamburger"
            onClick={onMenuClick}
            aria-label={isSidebarOpen ? "Close menu" : "Open menu"}
          >
            {isSidebarOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        )}
        <h2 className="admin-header-title">
          <Link to="/adminpanel" aria-label="Admin dashboard">{title}</Link>
        </h2>
      </div>

    </header>
  );
}
