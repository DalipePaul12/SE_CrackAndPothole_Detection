import { useEffect, useState } from "react";
import { getReports, getReportsUrl } from "../api/reports";
import { useRequest } from "./useRequest";

export function useMapReports(enabled = true) {
  const { data, ...request } = useRequest(enabled ? getReportsUrl({ page: 1, page_size: 500 }) : null);
  const [complete, setComplete] = useState(null);
  useEffect(() => {
    if (!data || data.total <= 500 || !data.total) return;
    let cancelled = false;
    async function loadRemaining() {
      const rows = [...data.results];
      for (let page = 2; (page - 1) * 500 < data.total; page++) {
        const result = await getReports({ page, page_size: 500 });
        if (cancelled) return;
        if (!result.success) {
          setComplete({ first: data, error: result.error || "Could not load all reports." });
          return;
        }
        rows.push(...result.data.results);
      }
      setComplete({ first: data, reports: rows });
    }
    loadRemaining();
    return () => { cancelled = true; };
  }, [data]);
  if (data?.total > 500) {
    if (complete?.first !== data) return { ...request, reports: [], loading: true };
    return { ...request, reports: complete.reports ?? [], error: complete.error };
  }
  return { reports: data?.results ?? [], ...request };
}
