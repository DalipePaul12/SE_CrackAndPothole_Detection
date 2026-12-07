import { useCallback, useMemo, useState } from "react";
import { getReportsUrl, getMyReportsUrl } from "../api/reports";
import { invalidate } from "../api/requestCache";
import { useRequest } from "./useRequest";

const PAGE_SIZE = 15;
export const invalidateReportsCache = () => invalidate("reports");

export function useReports({ mine = false, status, barangay, damage_type, severity } = {}) {
  const filters = JSON.stringify([mine, status, barangay, damage_type, severity]);
  const [pagination, setPagination] = useState({ filters, page: 1 });
  const page = pagination.filters === filters ? pagination.page : 1;
  if (pagination.filters !== filters) setPagination({ filters, page });
  const setPage = useCallback(value => setPagination(prev => ({
    filters, page: typeof value === "function" ? value(prev.page) : value,
  })), [filters]);
  const url = (mine ? getMyReportsUrl : getReportsUrl)({ status, barangay, damage_type, severity, page, page_size: PAGE_SIZE });
  const { data, ...request } = useRequest(url);
  const reports = useMemo(() => {
    const rows = Array.isArray(data?.results) ? data.results : Array.isArray(data) ? data : [];
    return rows.map(report => ({
      ...report, status: report.status?.toUpperCase(), ai_severity: report.ai_severity?.toLowerCase(),
      ai_damage_type: report.ai_damage_type?.toLowerCase(),
    }));
  }, [data]);
  return { ...request, reports, total: data?.total ?? reports.length, page, setPage, pageSize: PAGE_SIZE };
}
