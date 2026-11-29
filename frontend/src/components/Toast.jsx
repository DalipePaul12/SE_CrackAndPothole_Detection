import { useEffect, useEffectEvent } from "react";
import "./Toast.css";

export default function Toast({ id, type = "info", children, onDismiss, action, duration = 5000 }) {
  const dismiss = useEffectEvent(() => onDismiss(id));
  useEffect(() => {
    const timer = setTimeout(() => dismiss(), duration);
    return () => clearTimeout(timer);
  }, [id, duration]);

  return <div className="shared-toast" data-type={type}>
    <span role={type === "error" ? "alert" : "status"}>{children}</span>
    {action && <button type="button" onClick={action.onClick}>{action.label}</button>}
    <button type="button" aria-label="Dismiss notification" onClick={() => onDismiss(id)}>&times;</button>
  </div>;
}
