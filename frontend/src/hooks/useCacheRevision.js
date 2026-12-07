import { useSyncExternalStore } from "react";
import { revision, subscribe } from "../api/requestCache";

export function useCacheRevision(group) {
  return useSyncExternalStore(subscribe, () => revision(group));
}
