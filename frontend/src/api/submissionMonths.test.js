import test from "node:test";
import assert from "node:assert/strict";
import { submissionSummary } from "./submissionMonths.js";

test("counts every report across pages using the Manila month boundary", async () => {
  const reports = Array.from({ length: 101 }, (_, id) => ({ id, status: id % 2 ? "IN_PROGRESS" : "pending", created_at: "2025-12-31T16:00:00Z" }));
  reports[0].created_at = "2025-12-31T15:59:59Z";
  const fetchPage = async ({ page, page_size }) => ({
    success: true,
    data: { total: reports.length, results: reports.slice((page - 1) * page_size, page * page_size) },
  });
  const { months, total, pending, in_progress, resolved } = await submissionSummary(reports.slice(0, 15), reports.length, fetchPage, new Date("2026-01-01"));
  assert.deepEqual([total, pending, in_progress, resolved], [101, 51, 50, 0]);
  assert.deepEqual(months.map(month => month.count), [0, 0, 0, 0, 1, 100]);
  assert.equal(months.at(-1).label, "Jan");
});
