import DashboardGreeting from "../../components/DashboardGreeting";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AreaChart, Area, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { useAuthContext } from "../../pages/Contexts/AuthContext";
import { SkeletonTableRow } from "../../components/SkeletonRow";
import SeverityBadge from "../../components/SeverityBadge";
import { getBarangayTrend } from "../../api/analytics";
import { api } from "../../api/client";
import { peek, invalidate } from "../../api/requestCache";
import { useCacheRevision } from "../../hooks/useCacheRevision";
import AdminCommandCenter from "./AdminCommandCenter";
import "./AdminPanel.css";

const reportPath = "/adminpanel/reports";
const mapPath = "/adminpanel/map";
const endpoints = {
  summary: "/analytics/dashboard-summary", priority: "/analytics/priority-flags",
  recent: "/analytics/recent-reports?limit=8", activity: "/analytics/activity-feed?limit=8",
  hotspots: "/analytics/hotspots", monthly: "/analytics/monthly-reports",
  damage: "/analytics/damage-type-stats", severity: "/analytics/severity-stats",
  sla: "/analytics/sla-stats", ai: "/analytics/ai-insights", contractors: "/analytics/contractor-performance",
};
const management = { users: "/users?page=1&page_size=1", audit: "/audit-logs?page=1&page_size=5" };
const workloadFields = {
  total_reports: "Total reports", pending: "Pending review", verified: "Verified",
  in_progress: "In progress", resolved: "Resolved", declined: "Declined",
};
const priorityFields = [
  ["overdue_count", "Overdue past SLA", "overdue"],
  ["pending_over_3days", "Pending more than 3 days", "stale"],
  ["low_confidence_count", "Low AI confidence", "low_confidence"],
];

const list = value => Array.isArray(value) ? value : [];
const label = value => String(value ?? "").replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());
const amount = value => value == null ? "Unavailable" : Number(value).toLocaleString("en-PH");
const date = value => value ? new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeZone: "Asia/Manila" }).format(new Date(value)) : "Unavailable";
const percent = value => value == null ? null : value + "%";

function useDashboardData(superAdmin) {
  const revision = useCacheRevision("analytics");
  const users = useCacheRevision("users");
  const audit = useCacheRevision("audit-logs");
  const [results, setResults] = useState({});

  useEffect(() => {
    let active = true;
    const sources = superAdmin ? { ...endpoints, ...management } : endpoints;
    Object.entries(sources).forEach(async ([key, url]) => {
      let result;
      try {
        result = await api.get(url);
      } catch {
        result = { success: false };
      }
      if (active) setResults(previous => ({ ...previous, [key]: { ...result, revision } }));
    });
    return () => { active = false; };
  }, [revision, users, audit, superAdmin]);

  return {
    read: key => peek(endpoints[key] ?? management[key]) ?? results[key],
    refresh: () => invalidate("analytics", "users", "audit-logs"),
  };
}

function DataState({ result, children, empty, fallback = "No data available." }) {
  if (!result) return <div role="status">Loading <SkeletonTableRow cols={[2, 1]} /></div>;
  if (!result.success) return <p role="alert">Could not load this section. Use Refresh data to retry.</p>;
  if (result.data == null || empty?.(result.data)) return <p className="ap-muted">{fallback}</p>;
  return children(result.data);
}

function ReportMetrics({ data, fields }) {
  const entries = Object.entries(fields).filter(([key]) => data?.[key] != null);
  if (!entries.length) return <p className="ap-muted">No figures available.</p>;

  return <dl className="ap-metrics">{entries.map(([key, name]) => (
    <div key={key}><dt>{name}</dt><dd>{data[key]}</dd></div>
  ))}</dl>;
}

function DataTable({ columns, rows, caption }) {
  return <div className="ap-table-wrap">
    <table>
      <caption>{caption}</caption>
      <thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
      <tbody>{rows.map(({ key, cells }) => <tr key={key}>
        {cells.map((cell, index) => <td key={columns[index]}>{cell}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function BarangayTrend({ barangays }) {
  const version = useCacheRevision("analytics");
  const [selected, setSelected] = useState("");
  const [days, setDays] = useState(30);
  const [result, setResult] = useState(null);
  const barangay = barangays.some(item => item.barangay === selected) ? selected : barangays[0]?.barangay;

  useEffect(() => {
    if (!barangay) return;
    let active = true;
    getBarangayTrend(barangay, days).then(response => {
      if (active) setResult({ ...response, barangay, days });
    });
    return () => { active = false; };
  }, [barangay, days, version]);

  if (!barangay) return null;
  return <details>
    <summary>Barangay trends</summary>
    <div className="ap-filters">
      <label>Barangay<select value={barangay} onChange={event => setSelected(event.target.value)}>
        {barangays.map(item => <option key={item.barangay}>{item.barangay}</option>)}
      </select></label>
      <label>Reporting period<select value={days} onChange={event => setDays(Number(event.target.value))}>
        {[7, 30, 90].map(value => <option key={value} value={value}>{value} days</option>)}
      </select></label>
    </div>
    <DataState result={result?.barangay === barangay && result.days === days ? result : null}
      empty={data => !list(data).length} fallback="No reports in this period.">
      {data => <DataTable caption="Reports by period" columns={["Period", "Open", "Resolved"]}
        rows={list(data).map(row => ({ key: row.period, cells: [row.period, amount(row.open_count), amount(row.resolved_count)] }))} />}
    </DataState>
  </details>;
}

export function AdminDashboard({ superAdmin = false }) {
  const { read, refresh } = useDashboardData(superAdmin);
  const [barangay, setBarangay] = useState("");
  const [severity, setSeverity] = useState("");

  return <div className="ap-root">
      <DashboardGreeting role="Admin" />
    <header className="ap-heading">
      <div><h1>{superAdmin ? "Super Admin dashboard" : "Road repair dashboard"}</h1>
        <p className="ap-muted">Malabon City</p></div>
    </header>

    {superAdmin && <div className="ap-grid">
      <section className="ap-section">
        <h2>Users and roles</h2>
        <DataState result={read("users")}>{data =>
          <ReportMetrics data={{ total: data.total == null ? null : amount(data.total) }} fields={{ total: "Registered accounts" }} />
        }</DataState>
        <Link className="ap-action" to="/adminpanel/users">Manage users and roles</Link>
      </section>
      <section className="ap-section">
        <h2>Recent audit activity</h2>
        <DataState result={read("audit")} empty={data => !list(data.results).length} fallback="No audit entries yet.">
          {data => <ul className="ap-rows">{data.results.map(entry => <li key={entry.id}>
            <span>{label(entry.action)}{entry.target_resource && " ? " + label(entry.target_resource)}</span>
            <span className="ap-muted">{date(entry.timestamp)}</span>
          </li>)}</ul>}
        </DataState>
        <Link className="ap-action" to="/adminpanel/audit-logs">Open audit logs</Link>
      </section>
    </div>}

    <section className="ap-section">
      <h2>Needs attention</h2>
      <DataState result={read("priority")}>
        {data => {
          const flagged = priorityFields.filter(([key]) => data[key] > 0);
          const critical = list(data.critical_by_barangay).filter(row => row.count > 0);
          if (!flagged.length && !critical.length) {
            return <p className="ap-muted">{priorityFields.every(([key]) => data[key] != null) && Array.isArray(data.critical_by_barangay)
              ? "No reports flagged for urgent action." : "No priority figures available."}</p>;
          }
          return <ul className="ap-rows ap-priority">
            {flagged.map(([key, name, filter]) => <li key={key}>
              <Link to={reportPath + "?filter=" + filter}>{name}<strong>{amount(data[key])}</strong></Link>
            </li>)}
            {critical.map(row => <li key={row.barangay}>
              <Link to={mapPath + "?" + new URLSearchParams({ barangay: row.barangay, severity: "critical" })}>
                {"Critical in " + row.barangay}<strong>{amount(row.count)}</strong>
              </Link>
            </li>)}
          </ul>;
        }}
      </DataState>
      <div className="ap-actions">
        <Link className="ap-action ap-primary" to="/adminpanel/requests">Review requests</Link>
        <Link className="ap-action" to={reportPath + "?filter=urgent"}>Urgent reports</Link>
        <Link className="ap-action" to={mapPath}>View map</Link>
      </div>
    </section>

    <section className="ap-section">
      <h2>Recent reports</h2>
      <DataState result={read("recent")} empty={data => !list(data).length} fallback="No reports to review yet.">
        {data => {
          const reports = list(data);
          const filtered = reports.filter(row => (!barangay || row.location === barangay) && (!severity || row.severity === severity));
          return <>
            <div className="ap-filters">
              <label>Barangay<select value={barangay} onChange={event => setBarangay(event.target.value)}>
                <option value="">All barangays</option>
                {[...new Set(reports.map(row => row.location).filter(Boolean))].map(value => <option key={value}>{value}</option>)}
              </select></label>
              <label>Severity<select value={severity} onChange={event => setSeverity(event.target.value)}>
                <option value="">All severities</option>
                {[...new Set(reports.map(row => row.severity).filter(Boolean))].map(value => <option key={value}>{value}</option>)}
              </select></label>
            </div>
            {filtered.length ? <DataTable caption="Latest submitted reports" columns={["Report", "Barangay", "Severity", "Status", "Submitted"]}
              rows={filtered.map(row => ({ key: row.id, cells: [
                row.id + " " + row.type, row.location,
                <SeverityBadge severity={row.severity?.toLowerCase() === "medium" ? "moderate" : row.severity} showDamage={false} />,
                label(row.status), date(row.submitted),
              ] }))} /> : <p className="ap-muted">No recent reports match these filters.</p>}
          </>;
        }}
      </DataState>
      <Link className="ap-action" to={reportPath}>Open all reports</Link>
    </section>

    <div className="ap-grid">
      <section className="ap-section">
        <h2>Report workload</h2>
        <DataState result={read("summary")}>{data =>
          <ReportMetrics data={Object.fromEntries(Object.keys(workloadFields).filter(key => data[key] != null).map(key => [key, amount(data[key])]))} fields={workloadFields} />
        }</DataState>
        <Link className="ap-action" to="/adminpanel/managereports">Manage repairs</Link>
      </section>
      <section className="ap-section">
        <h2>Reports by barangay</h2>
        <DataState result={read("hotspots")} empty={data => !list(data).length} fallback="No barangay report counts available.">
          {data => <>
            <ul className="ap-rows">{list(data).map(row =>
              <li key={row.barangay}><Link to={mapPath + "?" + new URLSearchParams({ barangay: row.barangay })}>
                {row.barangay}<strong>{amount(row.count)}</strong>
              </Link></li>
            )}</ul>
            <BarangayTrend barangays={list(data)} />
          </>}
        </DataState>
      </section>
    </div>

    <section className="ap-section">
      <h2>Monthly report volume</h2>
      <DataState result={read("monthly")} empty={data => !list(data).length} fallback="No monthly report history yet.">
        {data => <div className="ap-trend">
          <div className="ap-chart" aria-hidden="true">
            <ResponsiveContainer width="100%" height={210}>
              <AreaChart data={list(data)} margin={{ top: 8, right: 12, bottom: 8, left: 0 }} accessibilityLayer={false}>
                <XAxis dataKey="month" stroke="var(--text-muted)" minTickGap={30} tickLine={false} />
                <YAxis width={44} stroke="var(--text-muted)" allowDecimals={false} tickLine={false} />
                <Area dataKey="count" stroke="var(--primary)" fill="var(--primary-subtle2)" isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <DataTable caption="Monthly report counts" columns={["Month", "Reports"]}
            rows={list(data).map(row => ({ key: row.month, cells: [row.month, amount(row.count)] }))} />
        </div>}
      </DataState>
    </section>

    <section className="ap-section">
      <h2>Operational details</h2>
      <details><summary>Service levels</summary>
        <DataState result={read("sla")}>{data => <ReportMetrics
          data={{ avg: data.avg_resolution_days, overdue: data.overdue_count, stale: data.pending_over_3days, rate: percent(data.on_time_rate_pct) }}
          fields={{ avg: "Average resolution days", overdue: "Overdue reports", stale: "Pending more than 3 days", rate: "Resolved within SLA" }} />}</DataState>
      </details>
      <details><summary>AI report signals</summary>
        <DataState result={read("ai")}>{data => <ReportMetrics
          data={{ low: percent(data.low_confidence_pct), change: percent(data.crack_change_pct), duplicates: data.duplicate_count, confidence: percent(data.avg_model_accuracy) }}
          fields={{ low: "Low confidence", change: "Weekly change in crack reports", duplicates: "Potential duplicate locations", confidence: "Average model confidence" }} />}</DataState>
      </details>
      {[["damage", "Damage types"], ["severity", "Severity totals"]].map(([key, title]) =>
        <details key={key}><summary>{title}</summary>
          <DataState result={read(key)}>{data => <ReportMetrics data={data}
            fields={Object.fromEntries(Object.keys(data).map(name => [name, label(name)]))} />}</DataState>
        </details>
      )}
      <details><summary>Recent report activity</summary>
        <DataState result={read("activity")} empty={data => !list(data).length} fallback="No activity yet.">
          {data => <ul className="ap-rows">{list(data).map((row, index) => <li key={index}>
            <span>{row.message}</span><span className="ap-muted">{date(row.timestamp)}</span>
          </li>)}</ul>}
        </DataState>
      </details>
      <details><summary>Contractor progress</summary>
        <DataState result={read("contractors")} empty={data => !list(data).length} fallback="No contractor progress available.">
          {data => <DataTable caption="Contractor repairs" columns={["Contractor", "Active", "Completed", "Average days"]}
            rows={list(data).map(row => ({ key: row.contractor_id, cells: [row.full_name, amount(row.active_projects), amount(row.completed_projects), amount(row.avg_resolution_days)] }))} />}
        </DataState>
      </details>
    </section>
  </div>;
}

export default function AdminPanel() {
  const { user } = useAuthContext();
  return user?.role === "superadmin" ? <AdminDashboard superAdmin /> : <AdminCommandCenter />;
}
