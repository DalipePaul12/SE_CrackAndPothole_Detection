import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import "./ReportActionSelect.css";

export default function ReportActionSelect({ reportId, actions, busy = false }) {
  const id = useId();
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const [open, setOpen] = useState(false);
  const label = `Actions for report #${reportId}`;

  function positionMenu() {
    const menu = menuRef.current;
    if (!menu?.matches(":popover-open")) return;
    const anchor = triggerRef.current.getBoundingClientRect();
    const gap = 4;
    const below = window.innerHeight - anchor.bottom - gap;
    const above = anchor.top - gap;
    menu.style.maxHeight = `${Math.max(0, Math.max(above, below) - gap)}px`;
    const top = menu.offsetHeight <= below || below >= above
      ? anchor.bottom + gap
      : anchor.top - menu.offsetHeight - gap;
    menu.style.top = `${top}px`;
    menu.style.left = `${Math.max(gap, Math.min(anchor.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - gap))}px`;
  }

  function handleMenuKey(event) {
    const items = Array.from(event.currentTarget.querySelectorAll("button:enabled"));
    const index = items.indexOf(document.activeElement);
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      items[next]?.focus();
    }
  }

  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", positionMenu, true);
    window.addEventListener("resize", positionMenu);
    return () => {
      window.removeEventListener("scroll", positionMenu, true);
      window.removeEventListener("resize", positionMenu);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className="report-action-select"
        aria-label={label}
        aria-busy={busy}
        aria-expanded={open}
        disabled={actions.every(action => action.disabled ?? busy)}
        popoverTarget={id}
      >
        {busy ? "Updating…" : "Actions"} <ChevronDown size={14} aria-hidden="true" />
      </button>
      <div
        id={id}
        ref={menuRef}
        popover="auto"
        role="group"
        aria-label={label}
        className="report-action-popover"
        onToggle={event => {
          setOpen(event.newState === "open");
          if (event.newState === "open") {
            positionMenu();
            menuRef.current.querySelector("button:enabled")?.focus({ preventScroll: true });
          }
        }}
        onKeyDown={handleMenuKey}
        onBlur={event => {
          if (event.relatedTarget && event.relatedTarget !== triggerRef.current && !event.currentTarget.contains(event.relatedTarget)) {
            event.currentTarget.hidePopover();
          }
        }}
      >
        {actions.map(action => (
          <button
            type="button"
            key={action.label}
            disabled={action.disabled ?? busy}
            onClick={() => {
              menuRef.current.hidePopover();
              action.run();
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
    </>
  );
}
