import { getReportsUrl } from "../api/reports";
import { useRequest } from "./useRequest";

export function useMapReports() {
  const { data, ...request } = useRequest(getReportsUrl({ page: 1, page_size: 500 }));
  return { reports: data?.results ?? [], ...request };
}
