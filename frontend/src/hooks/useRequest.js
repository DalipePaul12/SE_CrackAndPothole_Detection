import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { groupOf, invalidate, peek } from "../api/requestCache";
import { useCacheRevision } from "./useCacheRevision";

export function useRequest(url) {
  const group = url ? groupOf(url) : "";
  const version = useCacheRevision(group);
  const [last, setLast] = useState(null);
  const cached = peek(url);
  const result = cached ?? (last?.url === url ? last.result : null);
  useEffect(() => {
    if (!url) return;
    let active = true;
    api.get(url).then(response => {
      if (active) setLast({ url, result: response });
    });
    return () => { active = false; };
  }, [url, version]);
  return { data: result?.data, loading: Boolean(url) && !result, error: result?.error, refetch: useCallback(() => invalidate(group), [group]) };
}
