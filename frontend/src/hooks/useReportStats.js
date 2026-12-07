import { useRequest } from "./useRequest";

export function useReportStats() {
  const { data, loading, error, refetch } = useRequest("/reports/mine/stats");
  return { stats: data, loading, error, refetch };
}
