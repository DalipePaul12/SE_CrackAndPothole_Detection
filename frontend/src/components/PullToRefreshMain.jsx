import { useRef, useState } from "react";
import "./PullToRefreshMain.css";

const compactView = "(max-width: 1024px), (hover: none) and (pointer: coarse)";
const threshold = 90;

function canPull(target) {
  if (!window.matchMedia(compactView).matches || document.querySelector("dialog[open], [aria-modal='true']")) return false;
  if (target.closest(".leaflet-container, .maplibregl-map, .map-report-panel, input, textarea, select, [contenteditable='true']")) return false;
  for (let node = target; node; node = node.parentElement) {
    if (node.scrollTop > 1) return false;
  }
  return window.scrollY <= 1;
}

export default function PullToRefreshMain({ children, className }) {
  const start = useRef(null);
  const [hint, setHint] = useState("");
  const wheel = useRef({ time: -Infinity, distance: 0, eligible: false });

  function cancel() {
    start.current = null;
    setHint("");
  }

  function touchStart(event) {
    cancel();
    if (event.touches.length === 1 && canPull(event.target)) {
      const { clientX, clientY } = event.touches[0];
      start.current = { x: clientX, y: clientY };
    }
  }

  function distance(point) {
    const dy = point.clientY - start.current.y;
    return dy >= Math.abs(point.clientX - start.current.x) ? dy : 0;
  }

  function touchMove(event) {
    if (!start.current) return;
    const dy = distance(event.touches[0]);
    if (event.touches.length !== 1 || !dy) return cancel();
    setHint(dy >= threshold ? "Release to refresh" : dy > 12 ? "Pull to refresh" : "");
  }

  function touchEnd(event) {
    const ready = start.current && distance(event.changedTouches[0]) >= threshold && canPull(event.target);
    cancel();
    if (ready) window.location.reload();
  }

  function wheelUp(event) {
    const burst = wheel.current;
    if (event.timeStamp - burst.time > 250) {
      burst.eligible = canPull(event.target);
      burst.distance = 0;
    }
    burst.time = event.timeStamp;
    if (event.ctrlKey || event.deltaY >= 0 || Math.abs(event.deltaX) > -event.deltaY) burst.eligible = false;
    if (!burst.eligible) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
    burst.distance -= event.deltaY * unit;
    if (burst.distance >= 2 * threshold) {
      burst.eligible = false;
      window.location.reload();
    }
  }

  return (
    <main className={className} onTouchStart={touchStart} onTouchMove={touchMove}
      onTouchEnd={touchEnd} onTouchCancel={cancel} onWheel={wheelUp}>
      {hint && <span className="pull-refresh-hint" role="status">{hint}</span>}
      {children}
    </main>
  );
}
