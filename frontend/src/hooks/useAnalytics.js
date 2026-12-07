import { useMemo } from "react";
import { useRequest } from "./useRequest";

function label(value) {
  return value.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());
}
export function useAnalytics({ role = "citizen" } = {}) {
  const summary = useRequest("/analytics/dashboard-summary");
  const damage = useRequest("/analytics/damage-type-stats");
  const status = useRequest("/analytics/report-status-stats");
  const monthly = useRequest("/analytics/monthly-reports");
  const severity = useRequest("/analytics/severity-stats");
  const hotspots = useRequest(role === "citizen" ? null : "/analytics/hotspots");
  const requests = [summary, damage, status, monthly, severity, hotspots];
  return {
    summary: summary.data,
    damageStats: useMemo(() => Object.entries(damage.data ?? {}).map(([name, value]) => ({ name: label(name), value })), [damage.data]),
    statusStats: useMemo(() => Object.entries(status.data ?? {}).map(([name, count]) => ({ status: label(name), count })), [status.data]),
    monthlyData: useMemo(() => (Array.isArray(monthly.data) ? monthly.data : []).map(m => ({ period: m.month, Reports: m.count })), [monthly.data]),
    severityStats: useMemo(() => Object.entries(severity.data ?? {}).map(([name, value]) => ({ name: label(name), value })), [severity.data]),
    barangayRanking: hotspots.data ?? [],
    loading: requests.some(r => r.loading),
    error: requests.find(r => r.error)?.error,
  };
}
