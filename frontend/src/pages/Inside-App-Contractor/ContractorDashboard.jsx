import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, RefreshCw } from "lucide-react";
import SeverityBadge from "../../components/SeverityBadge";
import { SkeletonTableRow } from "../../components/SkeletonRow";
import { useContractorProjects } from "../../hooks/useContractorProjects";
import "./ContractorDashboard.css";

const projectPath = "/contractorpanel/projects";
const dayMs = 24 * 60 * 60 * 1000;
const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });
const dateLabel = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium" });
const monthLabel = new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", month: "short", year: "numeric" });
const statuses = {
  scheduled: "Pending acceptance",
  in_progress: "In progress",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
};

function dateValue(value) {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
}

function projectRow(project, today) {
  const status = project.status?.toLowerCase();
  const deadline = dateValue(project.estimated_completion_date);
  const dueDay = deadline == null ? null : calendar.format(deadline);
  const actionable = status === "scheduled" || status === "in_progress";

  return {
    project, status, deadline, dueDay, actionable,
    overdue: actionable && dueDay != null && dueDay < today,
    dueToday: actionable && dueDay === today,
  };
}

function completionSummary(projects, today) {
  const [year, month] = today.split("-").map(Number);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 6 + index, 1));
    return { key: date.toISOString().slice(0, 7), label: monthLabel.format(date), count: 0 };
  });
  const byMonth = new Map(months.map(item => [item.key, item]));
  let hasCompletionDates = false;
  let totalDays = 0;
  let datedTurnarounds = 0;

  for (const { project, status } of projects) {
    if (status !== "completed") continue;
    const completed = dateValue(project.actual_completion_date);
    if (completed == null) continue;
    hasCompletionDates = true;
    const bucket = byMonth.get(calendar.format(completed).slice(0, 7));
    if (bucket) bucket.count++;
    const assigned = dateValue(project.created_at);
    if (assigned != null && assigned <= completed) {
      totalDays += (completed - assigned) / dayMs;
      datedTurnarounds++;
    }
  }

  return {
    months, hasCompletionDates,
    average: datedTurnarounds ? Math.round(totalDays / datedTurnarounds) : null,
    maxMonth: Math.max(...months.map(item => item.count)),
  };
}

function ProjectList({ rows, assigned = false }) {
  return (
    <ul className="c-dashboard-list">
      {rows.map(({ project, status, deadline, overdue, dueToday, actionable }) => {
        const report = project.report ?? project;
        const title = report.street_name || report.barangay || report.exact_address || "Location unavailable";
        const created = dateValue(project.created_at);
        const severity = report.ai_severity?.toLowerCase();
        return (
          <li key={project.id}>
            <Link className="c-dashboard-project" to={projectPath + "/" + project.id} state={{ project }}>
              <div className="c-dashboard-identity">
                <strong>{title}</strong>
                <span className="c-dashboard-muted">
                  {"Project #" + project.id}
                  {report.barangay && report.barangay !== title && " \u00b7 " + report.barangay}
                </span>
              </div>
              <div className="c-dashboard-context">
                {report.ai_severity && (
                  <SeverityBadge severity={severity === "medium" ? "moderate" : severity} showDamage={false} inline />
                )}
                <span data-status={status}>{statuses[status] ?? "Status unavailable"}</span>
                {assigned ? (
                  <span className={overdue ? "c-dashboard-overdue" : "c-dashboard-muted"}>
                    {deadline == null ? "No deadline set" : (overdue ? "Overdue \u00b7 " : dueToday ? "Due today \u00b7 " : "Due ") + dateLabel.format(deadline)}
                  </span>
                ) : (
                  <span className="c-dashboard-muted">{created == null ? "Assignment date unavailable" : "Assigned " + dateLabel.format(created)}</span>
                )}
              </div>
              <span className="c-dashboard-open">
                {assigned && actionable ? status === "scheduled" ? "Review assignment" : "Open repair & proof" : "View project"}
                <ArrowRight size={17} aria-hidden="true" />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SectionState({ loading, error, empty, children }) {
  if (loading) return <div role="status" className="c-dashboard-muted">Loading projects<SkeletonTableRow cols={[2, 1]} /></div>;
  if (error) return <p className="c-dashboard-muted">Project data unavailable.</p>;
  return children || <p className="c-dashboard-muted">{empty}</p>;
}

export default function ContractorDashboard() {
  const { projects, loading, error, refetch } = useContractorProjects();
  const [today, setToday] = useState(() => calendar.format(Date.now()));
  useEffect(() => {
    const timer = setInterval(() => setToday(calendar.format(Date.now())), 60_000);
    return () => clearInterval(timer);
  }, []);
  const rows = projects.map(project => projectRow(project, today));
  const active = rows.filter(row => row.actionable);
  const assigned = rows.filter(row => row.actionable || row.status === "on_hold").sort((a, b) =>
    Number(b.actionable) - Number(a.actionable) || (a.deadline ?? Infinity) - (b.deadline ?? Infinity)
      || (dateValue(b.project.created_at) ?? 0) - (dateValue(a.project.created_at) ?? 0)
  );
  const recent = [...rows].sort((a, b) => (dateValue(b.project.created_at) ?? 0) - (dateValue(a.project.created_at) ?? 0)).slice(0, 5);
  const performance = completionSummary(rows, today);

  return (
    <div className="c-dashboard">
      <header className="c-dashboard-heading">
        <h1>Contractor dashboard</h1>
        <button className="c-dashboard-control" type="button" onClick={refetch} disabled={loading}>
          <RefreshCw size={17} aria-hidden="true" /> {error ? "Retry" : "Refresh projects"}
        </button>
      </header>
      {error && <p className="c-dashboard-error" role="alert">{error}</p>}

      <section className="c-dashboard-section">
        <h2>Assigned work</h2>
        <SectionState loading={loading} error={error} empty="No open assignments. New work will appear here.">
          {assigned.length > 0 && <>
            <dl className="c-dashboard-queue">
              <div><dt>Overdue</dt><dd className={active.some(row => row.overdue) ? "c-dashboard-overdue" : undefined}>{active.filter(row => row.overdue).length}</dd></div>
              <div><dt>Due today</dt><dd>{active.filter(row => row.dueToday).length}</dd></div>
              <div><dt>To accept</dt><dd>{active.filter(row => row.status === "scheduled").length}</dd></div>
              <div><dt>In progress</dt><dd>{active.filter(row => row.status === "in_progress").length}</dd></div>
            </dl>
            <ProjectList rows={assigned.slice(0, 6)} assigned />
          </>}
        </SectionState>
        <Link className="c-dashboard-control c-dashboard-primary" to={projectPath}>View all assigned projects</Link>
      </section>

      <section className="c-dashboard-section">
        <h2>Recent projects</h2>
        <SectionState loading={loading} error={error} empty="No project history yet.">
          {recent.length > 0 && <ProjectList rows={recent} />}
        </SectionState>
      </section>

      <section className="c-dashboard-section">
        <h2>Performance</h2>
        <SectionState loading={loading} error={error} empty="Performance will appear when completed projects are available.">
          {rows.some(row => row.status === "completed") && <>
            <dl className="c-dashboard-queue">
              <div><dt>Completed this month</dt><dd>{performance.hasCompletionDates ? performance.months.at(-1).count : "Unavailable"}</dd></div>
              <div><dt>Average assignment to completion</dt><dd>{performance.average == null ? "Unavailable" : performance.average + " days"}</dd></div>
            </dl>
            <h3>Completions in the last six months</h3>
            {performance.maxMonth > 0 ? (
              <dl className="c-dashboard-trend">
                {performance.months.map(month => (
                  <div key={month.key}>
                    <dt>{month.label}</dt>
                    <dd>
                      <span className="c-dashboard-track" aria-hidden="true">
                        <span style={{ width: (month.count / performance.maxMonth) * 100 + "%" }} />
                      </span>
                      <strong>{month.count}</strong>
                    </dd>
                  </div>
                ))}
              </dl>
            ) : <p className="c-dashboard-muted">No dated completions in this period.</p>}
          </>}
        </SectionState>
        <Link className="c-dashboard-control" to="/contractorpanel/completed">View completed projects</Link>
      </section>
    </div>
  );
}
