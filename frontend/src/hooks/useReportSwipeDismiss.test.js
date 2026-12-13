import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { useReportSwipeDismiss } from "./useReportSwipeDismiss.js";

test("only a downward swipe starting at the top dismisses the mobile report", () => {
  let handlers;
  let closed = 0;
  function Panel() {
    handlers = useReportSwipeDismiss(() => closed++);
    return null;
  }
  renderToString(createElement(Panel));
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  try {
    for (const [scrollTop, clientX, clientY, expected] of [
      [90, 0, 100, 0], [0, 100, 65, 0], [0, 0, -90, 0], [0, 0, 20, 0], [0, 0, 80, 1],
    ]) {
      handlers.onTouchStart({ currentTarget: { scrollTop }, touches: [{ clientX: 0, clientY: 0 }] });
      handlers.onTouchEnd({ currentTarget: { scrollTop: 0 }, changedTouches: [{ clientX, clientY }] });
      assert.equal(closed, expected);
    }
  } finally {
    delete globalThis.window;
  }
});
