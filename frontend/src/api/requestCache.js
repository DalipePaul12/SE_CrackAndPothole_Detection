const entries = new Map();
const revisions = new Map();
const listeners = new Set();
let owner;

export function scopeCache(identity) {
  if (identity !== owner) {
    entries.clear();
    revisions.clear();
    owner = identity;
  }
}

export function cachedRequest(key, load) {
  const existing = entries.get(key);
  if (existing?.promise) return existing.promise;
  const entry = { result: existing?.result };
  entries.set(key, entry);
  entry.promise = load().then(result => {
    if (result.success) entry.result = result;
    else if (entries.get(key) === entry) entries.delete(key);
    return result;
  }, error => {
    if (entries.get(key) === entry) entries.delete(key);
    throw error;
  });
  return entry.promise;
}

export const peek = key => entries.get(key)?.result;
export const revision = group => revisions.get(group) ?? 0;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function invalidate(...groups) {
  for (const key of entries.keys()) {
    if (groups.includes(groupOf(key))) {
      // Keep the last successful result visible while a replacement is in flight.
      entries.set(key, { result: entries.get(key).result });
    }
  }
  for (const group of groups) revisions.set(group, revision(group) + 1);
  for (const listener of listeners) listener();
}

export const groupOf = path => path.split(/[/?]/)[1];
export const reportGroups = ["reports", "projects", "contractor", "media", "analytics", "repair-tracking"];
export function invalidateMutation(path) {
  const group = groupOf(path);
  if (path === "/contractor/availability") {
    invalidate("users", "projects", "contractor", "audit-logs");
  } else if (reportGroups.includes(group) || path.includes("reset-report-statuses")) {
    invalidate(...reportGroups, "audit-logs", "notifications");
  } else if (["settings", "notifications", "users"].includes(group)) {
    invalidate(group, "audit-logs", ...(group === "users" ? ["projects", "analytics"] : []));
  }
}
