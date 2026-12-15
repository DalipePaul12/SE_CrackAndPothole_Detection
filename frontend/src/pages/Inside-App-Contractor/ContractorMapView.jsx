import { useMemo, useState } from "react";
import { useContractorProjects } from "../../hooks/useContractorProjects";
import { useMapReports } from "../../hooks/useMapReports";
import { getReportPin } from "../../utils/reportPin";
import { RoadDamageMap } from "../Inside-App-User/MapView";

const MAP_STATUS = { SCHEDULED: "pending", IN_PROGRESS: "in_progress", COMPLETED: "resolved" };

export default function ContractorMapView() {
  const { projects, loading, error, refetch } = useContractorProjects();
  const [showAll, setShowAll] = useState(false);
  const feed = useMapReports(showAll);
  const reports = useMemo(() => {
    const byReport = new Map(feed.reports.map(report => [String(report.id), report]));
    for (const project of projects) {
      const { report } = project;
      const id = report?.id ?? project.report_id;
      const status = MAP_STATUS[project.status?.toUpperCase()];
      const existing = byReport.get(String(id));
      const pin = (report && getReportPin(report)) || (existing && getReportPin(existing));
      if (!pin || id == null || !status || existing?.projectId > project.id) continue;
      byReport.set(String(id), {
        ...existing, ...report, id, projectId: project.id, status, created_at: project.created_at,
        latitude: pin[0], longitude: pin[1],
      });
    }
    return [...byReport.values()];
  }, [projects, feed.reports]);

  return <RoadDamageMap contractor showAll={showAll} onScopeChange={setShowAll}
    reports={reports} loading={loading || feed.loading}
    error={error || feed.error} refetch={() => { refetch(); if (showAll) feed.refetch(); }} />;
}
