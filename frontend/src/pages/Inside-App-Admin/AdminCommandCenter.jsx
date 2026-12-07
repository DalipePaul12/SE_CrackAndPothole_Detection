import DashboardGreeting from "../../components/DashboardGreeting";
import { invalidate, peek } from "../../api/requestCache";
import { useCacheRevision } from "../../hooks/useCacheRevision";
import { createElement, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import "./AdminCommandCenter.css";

import {
  PieChart, Pie, Cell,
  LineChart, Line,
  XAxis, YAxis, Tooltip, Legend,
  ResponsiveContainer, BarChart, Bar,
} from "recharts";

import {
  LayoutDashboard, CheckCircle2, AlertCircle, AlertTriangle,
  Clock, Settings2, Map, ClipboardList, Zap, SlidersHorizontal,
  Flame, BarChart2, MapPin, Timer, PieChartIcon, TrendingUp, TrendingDown,
  BrainCircuit, Radio, FolderOpen, Users,
} from "lucide-react";

import { getReports } from "../../api/reports";
import { useAnalytics } from "../../hooks/useAnalytics";
import {
  getSLAStats,
  getAIInsights,
  getRecentReports,
  getActivityFeed,
  getPriorityFlags,
  getContractorPerformance,
  getBarangayTrend,
} from "../../api/analytics";

const DAMAGE_COLORS = ["#2ba81d", "#134d05"];
const TREND_RANGES  = ["Daily", "Weekly", "Monthly"];
const BARANGAYS     = ["All", "Panghulo", "Dampalit", "Catmon", "Tonsuya", "Tañong", "Tambobong"];
const DATE_RANGES   = ["All time", "This week", "This month", "Last 3 months"];
const SEVERITY_OPTS = ["All", "Critical", "Non-Critical"];

function statusKey(s) {
  return (s ?? "").toLowerCase().replace(/[\s_]+/g, "");
}

const STATUS_COLOR_MAP = {
  pending:    "#fb8c00",
  verified:   "#7b1fa2",
  inprogress: "#1e88e5",
  resolved:   "#43a047",
  declined:   "#9e9e9e",
};

const ACTIVITY_DOT_MAP = {
  resolved: "command-dot-green",
  verified: "command-dot-purple",
  progress: "command-dot-blue",
  new:      "command-dot-teal",
  critical: "command-dot-red",
  declined: "command-dot-gray",
};

function Skeleton({ w = "100%", h = 32, radius = 8 }) {
  return <div className="command-skeleton" style={{ width: w, height: h, borderRadius: radius }} />;
}

function timeAgo(iso) {
  const m = Math.floor((Date.now() - new Date(iso)) / 60_000);
  if (m < 1)  return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function confColor(pct) {
  if (pct >= 80) return "#2e7d32";
  if (pct >= 60) return "#e65100";
  return "#c62828";
}

export default function AdminCommandCenter() {
  const navigate = useNavigate();

  const {
    summary,
    damageStats,
    statusStats,
    monthlyData,
    barangayRanking,
    severityStats,
    loading: loadingAnalytics,
    error: analyticsError,
  } = useAnalytics({ role: "admin" });

  const [sla,             setSla]             = useState(peek("/analytics/sla-stats")?.data ?? null);
  const [aiInsights,      setAiInsights]      = useState(peek("/analytics/ai-insights")?.data ?? null);
  const [recentReports,   setRecentReports]   = useState(peek("/analytics/recent-reports?limit=8")?.data ?? []);
  const [activityFeed,    setActivityFeed]    = useState(peek("/analytics/activity-feed?limit=8")?.data ?? []);
  const [priorityFlags,   setPriorityFlags]   = useState(peek("/analytics/priority-flags")?.data ?? null);
  const [contractorPerf,  setContractorPerf]  = useState(peek("/analytics/contractor-performance")?.data ?? []);
  const [loadingExtra,    setLoadingExtra]    = useState(!peek("/analytics/sla-stats"));
  const [errors,          setErrors]          = useState({});

  const [filterBarangay, setFilterBarangay] = useState("All");
  const [filterDate,     setFilterDate]     = useState("All time");
  const [filterSeverity, setFilterSeverity] = useState("All");
  const [trendRange,     setTrendRange]     = useState("Monthly");
  const [shortTrend, setShortTrend] = useState(null);
  const [now, setNow] = useState(Date.now);
  const clock = new Date(now).toLocaleTimeString("en-PH", {
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });

  // ── Barangay hotspot trend ───────────────────────────────────────────────
  const [selectedBarangay, setBtBarangay] = useState("");
  const btBarangay = selectedBarangay || barangayRanking[0]?.barangay || "";
  const [btDays,     setBtDays    ] = useState(30);
  const [barangayTrend, setBarangayTrend] = useState(null);
  const btKey = btBarangay + ":" + btDays;
  const btLoading = Boolean(btBarangay && barangayTrend?.key !== btKey);
  const btData = btLoading ? [] : (barangayTrend?.data ?? []);

  const refreshVersion = useCacheRevision("analytics");

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getSLAStats(),
      getAIInsights(),
      getRecentReports(8),
      getActivityFeed(8),
      getPriorityFlags(),
      getContractorPerformance(),
    ]).then(([slaRes, aiRes, recentRes, feedRes, prioRes, perfRes]) => {
      if (cancelled) return;
      const errs = {};
      if (slaRes.success) setSla(slaRes.data); else errs.sla = slaRes.error;
      if (aiRes.success) setAiInsights(aiRes.data); else errs.ai = aiRes.error;
      if (recentRes.success) setRecentReports(recentRes.data || []); else errs.recent = recentRes.error;
      if (feedRes.success) setActivityFeed(feedRes.data || []); else errs.feed = feedRes.error;
      if (prioRes.success) setPriorityFlags(prioRes.data); else errs.priority = prioRes.error;
      if (perfRes.success) setContractorPerf(perfRes.data || []); else errs.perf = perfRes.error;
      setErrors(errs);
      setLoadingExtra(false);
    });
    return () => { cancelled = true; };
  }, [refreshVersion]);

  function refreshDashboard() {
    invalidate("analytics", "reports");
  }

  // Fetch trend data whenever barangay or window changes.
  useEffect(() => {
    if (!btBarangay) return;
    let cancelled = false;
    getBarangayTrend(btBarangay, btDays).then((res) => {
      if (cancelled) return;
      if (res.success) {
        // Format the ISO date string into a short label for the x-axis.
        const formatted = (res.data || []).map((row) => ({
          ...row,
          period: (() => {
            const d = new Date(row.period + "T00:00:00");
            return d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
          })(),
        }));
        setBarangayTrend({ key: btKey, data: formatted });
      } else {
        setBarangayTrend({ key: btKey, data: [] });
      }
    });
    return () => { cancelled = true; };
  }, [btBarangay, btDays, btKey, refreshVersion]);

  const loadingMain = loadingAnalytics || loadingExtra;

  const severityMap = Object.fromEntries(
    (severityStats || []).map(({ name, value }) => [name.toLowerCase().replaceAll(" ", "_"), value])
  );

  useEffect(() => {
    if (trendRange === "Monthly") return;
    const daily = trendRange === "Daily";
    const duration = daily ? 1 : 7;
    const periods = daily ? 7 : 4;
    const today = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: "Asia/Manila" });
    const manilaDay = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const dayMs = 86_400_000;
    const end = Date.parse(manilaDay + "T00:00:00+08:00") + dayMs;
    let cancelled = false;
    Promise.all(Array.from({ length: periods }, async (_, index) => {
      const start = end - (periods - index) * duration * dayMs;
      const result = await getReports({
        created_from: new Date(start).toISOString(),
        created_before: new Date(start + duration * dayMs).toISOString(),
        page_size: 1,
      });
      return { period: today.format(new Date(start)), Reports: result.success ? result.data?.total : null };
    })).then((rows) => {
      if (!cancelled) setShortTrend({ range: trendRange, rows });
    });
    return () => { cancelled = true; };
  }, [trendRange, refreshVersion]);

  const trendLoading = trendRange !== "Monthly" && shortTrend?.range !== trendRange;
  const trendData = trendRange === "Monthly" ? monthlyData.slice(-6) : (shortTrend?.range === trendRange ? shortTrend.rows : []);
  const trendError = trendData.some(({ Reports }) => Reports == null);

  const trendInsight = (() => {
    if (trendError || trendData.length < 2) return null;
    const last = trendData[trendData.length - 1].Reports;
    const prev = trendData[trendData.length - 2].Reports;
    const pct  = prev ? Math.round(((last - prev) / prev) * 100) : 0;
    return {
      pct,
      peak: Math.max(...trendData.map((d) => d.Reports)),
      avg:  Math.round(trendData.reduce((a, d) => a + d.Reports, 0) / trendData.length),
    };
  })();

  const cutoff = filterDate === "All time" ? 0
    : now - ({ "This week": 7, "This month": 30, "Last 3 months": 90 }[filterDate] * 86_400_000);
  const filteredReports = recentReports.filter((r) => {
    if (cutoff && !(Date.parse(r.submitted) >= cutoff)) return false;
    if (filterBarangay !== "All" && r.location !== filterBarangay) return false;
    if (filterSeverity !== "All" && r.severity?.toLowerCase() !== filterSeverity.toLowerCase().replace("-", "_")) return false;
    return true;
  });

  const topCritical = priorityFlags?.critical_by_barangay?.[0];

  const summaryCards = [
    { id: "total",      label: "Total Reports", value: summary?.total_reports ?? 0,                            accent: "#155318", Icon: LayoutDashboard, delta: null },
    { id: "resolved",   label: "Resolved",       value: summary?.resolved ?? 0,                                accent: "#43a047", Icon: CheckCircle2,    delta: null },
    { id: "critical",   label: "Critical",        value: severityMap.critical ?? 0,                            accent: "#e53935", Icon: AlertCircle,     delta: (severityMap.critical ?? 0) > 0 ? "Needs immediate attention" : null, deltaClass: "command-delta-danger" },
    { id: "noncrit",    label: "Non-Critical",    value: severityMap.non_critical ?? (severityMap.low ?? 0) + (severityMap.medium ?? 0),  accent: "#fb8c00", Icon: AlertTriangle,   delta: null },
    { id: "pending",    label: "Pending Review",  value: summary?.pending ?? 0,                                accent: "#1e88e5", Icon: Clock,           delta: (summary?.pending ?? 0) > 5 ? "High queue" : null, deltaClass: "command-delta-danger" },
    { id: "inprogress", label: "In Progress",     value: summary?.in_progress ?? 0,                            accent: "#7b1fa2", Icon: Settings2,       delta: null },
  ];

  function goTo(path, params = {}) {
    const qs = new URLSearchParams(params).toString();
    navigate(qs ? `${path}?${qs}` : path);
  }

  return (
    <div className="command-root">
      <DashboardGreeting role="Admin" />

      {(analyticsError || Object.keys(errors).length > 0) && (
        <div className="command-error-banner" role="alert">
          <span>
            <AlertTriangle size={14} style={{ marginRight: 6, verticalAlign: "middle" }} />
            Some data failed to load.
          </span>
          <button className="command-retry-btn" onClick={refreshDashboard}>Retry</button>
        </div>
      )}

      <div className="command-topbar">
        <div>
          <h1 className="command-topbar-title">Command Center</h1>
          <p className="command-topbar-sub">
            <span className="command-clock-dot" />
            Live · {clock}
          </p>
        </div>
        <div className="command-quick-actions">
          <button className="command-qa-btn" onClick={() => goTo("/adminpanel/map")}>
            <Map size={14} /> View Map
          </button>
          <button className="command-qa-btn" onClick={() => goTo("/adminpanel/reports")}>
            <ClipboardList size={14} /> Reports
          </button>
          <button className="command-qa-btn command-qa-primary" onClick={() => goTo("/adminpanel/reports", { filter: "urgent" })}>
            <Zap size={14} /> Urgent Actions
          </button>
        </div>
      </div>

      <div className="command-filter-bar">
        <span className="command-filter-label">
          <SlidersHorizontal size={12} style={{ marginRight: 4, verticalAlign: "middle" }} />Filter
        </span>
        {[
          { id: "bar",  val: filterBarangay, set: setFilterBarangay, opts: BARANGAYS,     label: "Barangay" },
          { id: "date", val: filterDate,     set: setFilterDate,     opts: DATE_RANGES,   label: "Date" },
          { id: "sev",  val: filterSeverity, set: setFilterSeverity, opts: SEVERITY_OPTS, label: "Severity" },
        ].map(({ id, val, set, opts, label }) => (
          <select key={id} className="command-select" value={val} onChange={(e) => set(e.target.value)} aria-label={label}>
            {opts.map((o) => <option key={o}>{o}</option>)}
          </select>
        ))}
        <span className="command-filter-result">
          {[
            filterBarangay !== "All" && filterBarangay,
            filterSeverity !== "All" && filterSeverity,
            filterDate     !== "All time" && filterDate,
          ].filter(Boolean).join(" · ") || "Showing all reports"}
        </span>
      </div>

      <div className="command-priority-panel" role="region" aria-label="Urgent actions">
        <div className="command-pp-header">
          <span className="command-pp-dot" />
          <Flame size={15} color="#e65100" />
          <span className="command-pp-title">Urgent Actions Required</span>
        </div>
        <div className="command-pp-items">
          {loadingMain
            ? [1, 2, 3].map((i) => (
                <div key={i} className="command-pp-item command-pp-skeleton">
                  <Skeleton h={18} radius={5} />
                </div>
              ))
            : (
              <>
                {topCritical && (
                  <button
                    className="command-pp-item command-pp-danger"
                    onClick={() => goTo("/adminpanel/map", {
                      barangay: topCritical.barangay,
                      severity: "critical",
                    })}
                  >
                    <span className="command-pp-badge command-pp-command-badge-red">{topCritical.count}</span>
                    Critical in {topCritical.barangay}
                  </button>
                )}
                {priorityFlags?.pending_over_3days > 0 && (
                  <button
                    className="command-pp-item command-pp-warn"
                    onClick={() => goTo("/adminpanel/reports", { filter: "stale" })}
                  >
                    <span className="command-pp-badge command-pp-command-badge-orange">{priorityFlags.pending_over_3days}</span>
                    Pending &gt; 3 days
                  </button>
                )}
                {priorityFlags?.low_confidence_count > 0 && (
                  <button
                    className="command-pp-item command-pp-info"
                    onClick={() => goTo("/adminpanel/reports", { filter: "low_confidence" })}
                  >
                    <span className="command-pp-badge command-pp-command-badge-blue">{priorityFlags.low_confidence_count}</span>
                    Low AI confidence
                  </button>
                )}
                {priorityFlags?.overdue_count > 0 && (
                  <button
                    className="command-pp-item command-pp-warn"
                    onClick={() => goTo("/adminpanel/reports", { filter: "overdue" })}
                  >
                    <span className="command-pp-badge command-pp-command-badge-orange">{priorityFlags.overdue_count}</span>
                    Overdue past SLA
                  </button>
                )}
                {!priorityFlags && (
                  <span className="command-pp-empty">No urgent actions right now</span>
                )}
              </>
            )}
        </div>
      </div>

      <div className="command-summary-grid">
        {summaryCards.map(({ id, label, value, accent, Icon, delta, deltaClass }) => (
          <div key={id} className="command-scard">
            <div className="command-scard-bar" style={{ background: accent }} />
            <div className="command-scard-header">
              <span className="command-scard-label">{label}</span>
              <span className="command-scard-icon" style={{ color: accent }}>
                {createElement(Icon, { size: 16, strokeWidth: 2, "aria-hidden": true })}
              </span>
            </div>
            <div className="command-scard-value">
              {loadingMain ? <Skeleton w={52} h={30} /> : value}
            </div>
            {delta && <div className={`command-scard-delta ${deltaClass ?? ""}`}>{delta}</div>}
          </div>
        ))}
      </div>

      <div className="command-row-2col">

        <div className="command-panel">
          <div className="command-panel-title">
            <span className="command-panel-icon-pill command-pill-green">
              <BarChart2 size={13} color="#1b5e20" />
            </span>
            Status Summary
          </div>
          {loadingMain ? <Skeleton h={220} /> : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={statusStats} barSize={36} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                <XAxis dataKey="status" tick={{ fill: "#888", fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#aaa" }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.12)", fontSize: 12 }}
                  cursor={{ fill: "rgba(21,83,24,0.05)" }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                  {statusStats.map((entry, i) => (
                    <Cell key={i} fill={STATUS_COLOR_MAP[statusKey(entry.status)] ?? "#155318"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="command-panel">
          <div className="command-panel-title">
            <span className="command-panel-icon-pill command-pill-red">
              <MapPin size={13} color="#b71c1c" />
            </span>
            Top Hotspot Areas
            <button className="command-panel-link" onClick={() => goTo("/adminpanel/map")}>
              View on Map →
            </button>
          </div>
          {loadingMain
            ? [1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={22} style={{ marginBottom: 8 }} />)
            : barangayRanking.length === 0
              ? <p className="command-empty">No hotspot data available.</p>
              : (
                <div className="command-hs-list">
                  {barangayRanking.slice(0, 5).map((h, i) => {
                    const pct = Math.round((h.count / (barangayRanking[0]?.count || 1)) * 100);
                    return (
                      <div
                        key={h.barangay}
                        className="command-hs-row command-hs-row-clickable"
                        onClick={() => goTo("/adminpanel/map", { barangay: h.barangay })}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => e.key === "Enter" && goTo("/adminpanel/map", { barangay: h.barangay })}
                      >
                        <span className={`command-hs-rank ${i === 0 ? "command-hs-rank-top" : ""}`}>{i + 1}</span>
                        <span className="command-hs-name">{h.barangay}</span>
                        <div className="command-hs-track">
                          <div className="command-hs-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="command-hs-count">{h.count}</span>
                      </div>
                    );
                  })}
                </div>
              )}
        </div>
      </div>

      <div className="command-row-2col">

        <div className="command-panel">
          <div className="command-panel-title">
            <span className="command-panel-icon-pill command-pill-blue">
              <Timer size={13} color="#1565c0" />
            </span>
            SLA &amp; Delay Tracking
          </div>
          {loadingMain
            ? <div className="command-sla-grid"><Skeleton h={80} /><Skeleton h={80} /><Skeleton h={80} /><Skeleton h={80} /></div>
            : (
              <div className="command-sla-grid">
                {[
                  { val: sla?.avg_resolution_days != null ? `${sla.avg_resolution_days.toFixed(1)}d` : "—", label: "Avg resolution time", cls: "" },
                  { val: sla?.overdue_count ?? 0,           label: "Overdue reports",  cls: (sla?.overdue_count ?? 0) > 0 ? "command-sla-danger" : "" },
                  { val: sla?.pending_over_3days ?? 0,      label: "Pending > 3 days", cls: (sla?.pending_over_3days ?? 0) > 0 ? "command-sla-warn" : "" },
                  { val: sla?.on_time_rate_pct != null ? `${sla.on_time_rate_pct}%` : "—", label: "On-time rate", cls: "" },
                ].map(({ val, label, cls }, i) => (
                  <div key={i} className={`command-sla-card ${cls}`}>
                    <div className="command-sla-val">{val}</div>
                    <div className="command-sla-label">{label}</div>
                  </div>
                ))}
              </div>
            )}
        </div>

        <div className="command-panel">
          <div className="command-panel-title">
            <span className="command-panel-icon-pill command-pill-purple">
              <PieChartIcon size={13} color="#6a1b9a" />
            </span>
            Damage Categories
          </div>
          {loadingMain ? <Skeleton h={200} /> : (
            <ResponsiveContainer width="100%" height={210}>
              <PieChart>
                <Pie data={damageStats} dataKey="value" nameKey="name" cx="50%" cy="44%" innerRadius={56} outerRadius={82} paddingAngle={4}>
                  {damageStats.map((_, i) => (
                    <Cell key={i} fill={DAMAGE_COLORS[i % DAMAGE_COLORS.length]} stroke="none" />
                  ))}
                </Pie>
                <Legend verticalAlign="bottom" iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12, color: "#666" }} />
                <Tooltip contentStyle={{ borderRadius: 8, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.12)", fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="command-panel command-panel-full">
        <div className="command-panel-title">
          <span className="command-panel-icon-pill command-pill-green">
            <TrendingUp size={13} color="#1b5e20" />
          </span>
          Submission Trends
          <div className="command-trend-controls">
            {TREND_RANGES.map((r) => (
              <button key={r} className={`command-trend-btn ${trendRange === r ? "active" : ""}`} onClick={() => setTrendRange(r)}>
                {r}
              </button>
            ))}
          </div>
        </div>
        {loadingMain || trendLoading ? <Skeleton h={180} /> : trendError ? (
          <p className="command-empty">Submission trends are unavailable for this range.</p>
        ) : (
          <>
            <ResponsiveContainer width="100%" height={180}>
              <LineChart data={trendData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <XAxis dataKey="period" tick={{ fill: "#888", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: "#aaa" }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 8, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.12)", fontSize: 12 }} />
                <Line type="monotone" dataKey="Reports" stroke="#155318" strokeWidth={2.5} dot={{ r: 4, fill: "#155318", strokeWidth: 0 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
            {trendInsight && (
              <div className="command-trend-chips">
                <span className={`command-chip ${trendInsight.pct >= 0 ? "command-chip-up" : "command-chip-down"}`}>
                  {trendInsight.pct >= 0
                    ? <TrendingUp size={11} style={{ display: "inline", verticalAlign: "middle", marginRight: 2 }} />
                    : <TrendingDown size={11} style={{ display: "inline", verticalAlign: "middle", marginRight: 2 }} />
                  }
                  {trendInsight.pct >= 0 ? "+" : ""}{trendInsight.pct}% vs previous
                </span>
                <span className="command-chip command-chip-neutral">Peak: <strong>{trendInsight.peak}</strong></span>
                <span className="command-chip command-chip-neutral">Avg: <strong>{trendInsight.avg}</strong> / period</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Barangay Hotspot Trend ─────────────────────────────────────── */}
      <div className="command-panel command-panel-full">
        <div className="command-panel-title">
          <span className="command-panel-icon-pill command-pill-amber">
            <MapPin size={13} color="#e65100" />
          </span>
          Barangay Hotspot Trend
          {/* Barangay selector — populated from live hotspot ranking */}
          <select
            className="command-select"
            value={btBarangay}
            onChange={(e) => setBtBarangay(e.target.value)}
            disabled={barangayRanking.length === 0}
            style={{ marginLeft: 10 }}
            aria-label="Select barangay"
          >
            {(barangayRanking.length > 0 ? barangayRanking : BARANGAYS.slice(1).map((b) => ({ barangay: b }))).map((h) => (
              <option key={h.barangay} value={h.barangay}>{h.barangay}</option>
            ))}
          </select>
          {/* Lookback window */}
          <div className="command-trend-controls" style={{ marginLeft: "auto" }}>
            {[30, 60, 90].map((d) => (
              <button
                key={d}
                className={`command-trend-btn ${btDays === d ? "active" : ""}`}
                onClick={() => setBtDays(d)}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>
        {btLoading || (!btBarangay && barangayRanking.length === 0)
          ? <div style={{ height: 200 }}><Skeleton h={200} /></div>
          : btData.length === 0
            ? <p className="command-empty">No reports found for <strong>{btBarangay}</strong> in the last {btDays} days.</p>
            : (
              <ResponsiveContainer width="100%" height={200}>
                <LineChart data={btData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                  <XAxis dataKey="period" tick={{ fill: "#888", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: "#aaa" }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.12)", fontSize: 12 }} />
                  <Legend verticalAlign="bottom" iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12, color: "#666" }} />
                  <Line type="monotone" dataKey="open_count"     name="Open"     stroke="#fb8c00" strokeWidth={2.5} dot={{ r: 3, fill: "#fb8c00",  strokeWidth: 0 }} activeDot={{ r: 5 }} />
                  <Line type="monotone" dataKey="resolved_count" name="Resolved" stroke="#43a047" strokeWidth={2.5} dot={{ r: 3, fill: "#43a047",  strokeWidth: 0 }} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
      </div>

      <div className="command-row-2col">

        <div className="command-panel">
          <div className="command-panel-title">
            <span className="command-panel-icon-pill command-pill-purple">
              <BrainCircuit size={13} color="#6a1b9a" />
            </span>
            AI Insights
            <span className="command-badge-pill">ml_service</span>
          </div>
          {loadingMain
            ? [1, 2, 3, 4].map((i) => <Skeleton key={i} h={44} style={{ marginBottom: 8 }} />)
            : (
              <div className="command-ai-list">
                {aiInsights?.low_confidence_pct != null && (
                  <div className="command-ai-row command-ai-warn">
                    <span className="command-ai-tag command-tag-warn">Warning</span>
                    {aiInsights.low_confidence_pct.toFixed(0)}% of reports have low AI confidence (&lt;50%)
                  </div>
                )}
                {aiInsights?.crack_change_pct != null && (
                  <div className={`command-ai-row ${aiInsights.crack_change_pct > 0 ? "command-ai-danger" : "command-ai-info"}`}>
                    <span className={`command-ai-tag ${aiInsights.crack_change_pct > 0 ? "command-tag-danger" : "command-tag-ok"}`}>Trend</span>
                    Crack reports {aiInsights.crack_change_pct > 0 ? "increased" : "decreased"} by {aiInsights.crack_change_pct > 0 ? "+" : ""}{aiInsights.crack_change_pct.toFixed(0)}% this week
                  </div>
                )}
                {aiInsights?.duplicate_count > 0 && (
                  <div className="command-ai-row command-ai-info">
                    <span className="command-ai-tag command-tag-info">Duplicate</span>
                    {aiInsights.duplicate_count} location{aiInsights.duplicate_count > 1 ? "s" : ""} reported multiple times
                  </div>
                )}
                {aiInsights?.avg_model_accuracy != null && (
                  <div className="command-ai-row command-ai-ok">
                    <span className="command-ai-tag command-tag-ok">Model</span>
                    Model accuracy stable at {aiInsights.avg_model_accuracy.toFixed(0)}% avg this period
                  </div>
                )}
                {!aiInsights && <p className="command-empty">AI insights unavailable.</p>}
              </div>
            )}
        </div>

        <div className="command-panel">
          <div className="command-panel-title">
            <span className="command-panel-icon-pill command-pill-blue">
              <Radio size={13} color="#1565c0" />
            </span>
            Live Activity Feed
            <span
              className="command-panel-link"
              title="View system audit logs"
              style={{ cursor: "pointer" }}
              onClick={() => navigate("/adminpanel/audit-logs")}
            >
              Full log →
            </span>
          </div>
          {loadingMain
            ? [1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={28} style={{ marginBottom: 8 }} />)
            : activityFeed.length === 0
              ? <p className="command-empty">No recent activity.</p>
              : (
                <ul className="command-feed">
                  {activityFeed.map((item, i) => (
                    <li key={i} className="command-feed-item">
                      <span className={`command-feed-dot ${ACTIVITY_DOT_MAP[item.type] ?? "command-dot-gray"}`} />
                      <span className="command-feed-text">{item.message}</span>
                      <span className="command-feed-time">{timeAgo(item.timestamp)}</span>
                    </li>
                  ))}
                </ul>
              )}
        </div>
      </div>

      <div className="command-panel command-panel-full">
        <div className="command-panel-title">
          <span className="command-panel-icon-pill command-pill-green">
            <FolderOpen size={13} color="#1b5e20" />
          </span>
          Recent Reports
          <button className="command-panel-link" onClick={() => goTo("/adminpanel/reports")}>
            View all →
          </button>
        </div>
        {loadingMain
          ? <Skeleton h={200} />
          : filteredReports.length === 0
            ? <p className="command-empty">No reports match the current filters.</p>
            : (
              <div className="command-table-wrap">
                <table className="command-table">
                  <thead>
                    <tr>
                      {["Report ID", "Type", "Location", "Severity", "Status", "AI Confidence", "Submitted"].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReports.map((r) => (
                      <tr
                        key={r.id}
                        className="command-table-row"
                        onClick={() => goTo(`/adminpanel/reports/${r.id}`)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => e.key === "Enter" && goTo(`/adminpanel/reports/${r.id}`)}
                      >
                        <td className="command-td-id">{r.id}</td>
                        <td>{r.type}</td>
                        <td>{r.location}</td>
                        <td><span className={`command-badge command-badge-${r.severity?.toLowerCase()}`}>{r.severity}</span></td>
                        <td><span className={`command-badge command-badge-${r.status?.toLowerCase()}`}>{r.status}</span></td>
                        <td>
                          <span className="command-confidence" style={{ color: confColor(r.confidence ?? 0) }}>
                            {r.confidence != null ? `${r.confidence}%` : "—"}
                          </span>
                        </td>
                        <td className="command-td-date">
                          {r.submitted
                            ? new Date(r.submitted).toLocaleDateString("en-PH", { month: "short", day: "numeric" })
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </div>

      <div className="command-panel command-panel-full">
        <div className="command-panel-title">
          <span className="command-panel-icon-pill command-pill-blue">
            <Users size={13} color="#1565c0" />
          </span>
          Contractor Performance
        </div>
        {loadingMain ? (
          <Skeleton h={160} />
        ) : contractorPerf.length === 0 ? (
          <p className="command-empty">No contractor data available.</p>
        ) : (
          <div className="command-table-wrap">
            <table className="command-table">
              <thead>
                <tr>
                  {["Contractor", "Email", "Active Projects", "Completed", "Avg Resolution"].map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {contractorPerf.map(c => (
                  <tr key={c.contractor_id} className="command-table-row">
                    <td style={{ fontWeight: 600 }}>{c.full_name}</td>
                    <td style={{ color: "var(--subtext)", fontSize: "0.82rem" }}>{c.email}</td>
                    <td>
                      <span
                        className="command-badge"
                        style={{
                          background: c.active_projects > 0 ? "#e3f2fd" : "var(--bg)",
                          color: c.active_projects > 0 ? "#1565c0" : "var(--subtext)",
                          fontWeight: 700,
                          padding: "2px 10px",
                          borderRadius: 10,
                        }}
                      >
                        {c.active_projects}
                      </span>
                    </td>
                    <td>
                      <span
                        className="command-badge"
                        style={{
                          background: c.completed_projects > 0 ? "#e8f5e9" : "var(--bg)",
                          color: c.completed_projects > 0 ? "#2e7d32" : "var(--subtext)",
                          fontWeight: 700,
                          padding: "2px 10px",
                          borderRadius: 10,
                        }}
                      >
                        {c.completed_projects}
                      </span>
                    </td>
                    <td style={{ color: c.avg_resolution_days != null ? "var(--text)" : "var(--subtext)" }}>
                      {c.avg_resolution_days != null ? `${c.avg_resolution_days}d` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
}