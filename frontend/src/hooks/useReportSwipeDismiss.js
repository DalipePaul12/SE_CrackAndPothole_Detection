import { useRef } from "react";

export function useReportSwipeDismiss(closePanel) {
  const start = useRef(null);

  return {
    onTouchStart(event) {
      start.current = null;
      if (event.touches.length !== 1 || event.currentTarget.scrollTop > 1 ||
          !window.matchMedia("(max-width: 1024px)").matches) return;
      const touch = event.touches[0];
      start.current = { x: touch.clientX, y: touch.clientY };
    },
    onTouchCancel() {
      start.current = null;
    },
    onTouchEnd(event) {
      const origin = start.current;
      start.current = null;
      if (!origin || event.currentTarget.scrollTop > 1) return;
      const touch = event.changedTouches[0];
      const distance = touch.clientY - origin.y;
      if (distance >= 60 && distance > Math.abs(touch.clientX - origin.x)) closePanel();
    },
  };
}
