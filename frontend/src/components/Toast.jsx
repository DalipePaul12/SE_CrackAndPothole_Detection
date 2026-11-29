import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { getActiveDialog, subscribeDialog } from "./dialogLayer";
import "./Toast.css";

export function ToastStack({ children, className }) {
  const dialog = useSyncExternalStore(subscribeDialog, getActiveDialog);
  const anchor = useRef(null);
  const [host] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    host.setAttribute("class", dialog ? "dialog-toast-stack" : className);
    (dialog ?? anchor.current).append(host);
    return () => host.remove();
  }, [className, dialog, host]);

  return <><div ref={anchor} />{createPortal(children, host)}</>;
}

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
