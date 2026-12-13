import { Link } from "react-router-dom";
import "./ContractorHeader.css";

export default function ContractorHeader({ title = "Contractor Panel", isCollapsed }) {
  return (
    <header className={`contractor-header${isCollapsed ? " collapsed" : ""}`}>
      <div className="contractor-header-left">
        <h2 className="contractor-header-title">
          <Link to="/contractorpanel/dashboard" aria-label="Contractor dashboard">{title}</Link>
        </h2>
      </div>
    </header>
  );
}
