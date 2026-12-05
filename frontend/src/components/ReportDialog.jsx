import "./ReportDialog.css";
import { registerDialog } from "./dialogLayer";
import { useLayoutEffect, useRef } from "react";

function useNativeDialog(ref, open = true) {
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    const unregister = registerDialog(dialog);
    return () => {
      unregister();
      if (dialog.open) dialog.close();
      queueMicrotask(() => {
        if (opener?.isConnected) opener.focus({ preventScroll: true });
      });
    };
  }, [ref, open]);
}

export default function ReportDialog({ label, onClose, children, onEscape = onClose, panel = false, open = true, className }) {
  const ref = useRef(null);
  useNativeDialog(ref, open);

  return (
    <dialog ref={ref} aria-label={label} onClick={(event) => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) onEscape?.();
      }}
      className={panel ? "shared-dialog" : className ?? "report-dialog-overlay"}
      style={panel || className ? undefined : {
        position: "fixed", inset: 0, width: "100%", height: "100%", maxWidth: "none",
        maxHeight: "none", margin: 0, padding: 0, border: 0, background: "transparent",
        overflow: "hidden",
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        event.stopPropagation();
        onEscape?.();
      }}>
      {panel ? <>
        <header><h2>{label}</h2><button type="button" onClick={onClose}>Close</button></header>
        <div className="shared-dialog-body">{children}</div>
      </> : children}
    </dialog>
  );
}
