import { RefreshCw } from "lucide-react";
import "./RefreshButton.css";

export default function RefreshButton({ iconOnly = false, label = "Refresh", onClick = () => window.location.reload(), disabled = false }) {
  return (
    <button type="button" className="refresh-btn" aria-label={label} title={iconOnly ? label : undefined} onClick={onClick} disabled={disabled}>
      <RefreshCw size={14} aria-hidden="true" />
      {!iconOnly && "Refresh"}
    </button>
  );
}
