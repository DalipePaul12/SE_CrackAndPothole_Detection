import { cachedRequest, scopeCache, invalidateMutation } from "./requestCache.js";
export const BASE_URL = import.meta.env.VITE_API_URL || "";
const API_PREFIX = "/api/v1";

// ── Token storage — single source of truth shared with useAuth.js ─────────────
const TOKEN_KEY   = "access_token";
const REFRESH_KEY = "refresh_token";

export const tokenStorage = {
  getAccess:  ()      => localStorage.getItem(TOKEN_KEY),
  getRefresh: ()      => localStorage.getItem(REFRESH_KEY),
  setAccess:  (token) => localStorage.setItem(TOKEN_KEY, token),
  setRefresh: (token) => localStorage.setItem(REFRESH_KEY, token),
  clear: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export function sessionClaims(token) {
  try {
    return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return null;
  }
}

function syncCacheOwner() {
  const claims = sessionClaims(tokenStorage.getAccess());
  scopeCache(claims ? JSON.stringify([claims.sub, claims.role]) : null);
}
syncCacheOwner();
window.addEventListener("session-change", syncCacheOwner);
window.addEventListener("storage", syncCacheOwner);

export function validAccess(token) {
  const claims = sessionClaims(token);
  return Boolean(claims?.sub && claims.role && claims.exp * 1000 > Date.now());
}

export function saveSession(access, refresh, profile) {
  const claims = sessionClaims(access);
  if (!claims?.sub) return;
  const user = {
    public_id: claims.sub,
    id: profile?.id ?? claims.sub,
    role: profile?.role ?? claims.role,
    full_name: profile?.full_name,
    email: profile?.email,
  };
  tokenStorage.setAccess(access);
  if (refresh) tokenStorage.setRefresh(refresh);
  localStorage.setItem("user", JSON.stringify(user));
  window.dispatchEvent(new Event("session-change"));
}

export function clearSession() {
  tokenStorage.clear();
  localStorage.removeItem("user");
  window.dispatchEvent(new Event("session-change"));
}

let pendingRefresh;
export function attemptTokenRefresh(access = tokenStorage.getAccess()) {
  const current = tokenStorage.getAccess();
  if (access !== current) return Promise.resolve(current);
  const refresh = tokenStorage.getRefresh();
  if (pendingRefresh?.refresh === refresh) return pendingRefresh.promise;
  const task = { refresh };
  pendingRefresh = task;
  task.promise = (async () => {
    try {
      if (!refresh) {
        clearSession();
        return null;
      }
      const response = await fetch(`${BASE_URL}${API_PREFIX}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        if (response.status < 500 || !validAccess(current)) {
          if (tokenStorage.getRefresh() === refresh) clearSession();
        }
        return null;
      }
      const body = await response.json();
      const data = body.data ?? body;
      if (tokenStorage.getRefresh() !== refresh) return tokenStorage.getAccess();
      if (!validAccess(data.access_token) || !data.refresh_token) {
        clearSession();
        return null;
      }
      saveSession(data.access_token, data.refresh_token, data.user);
      return data.access_token;
    } catch {
      if (tokenStorage.getRefresh() === refresh && !validAccess(current)) clearSession();
      return null;
    }
  })().finally(() => {
    if (pendingRefresh === task) pendingRefresh = undefined;
  });
  return task.promise;
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ── Core request ──────────────────────────────────────────────────────────────
async function request(endpoint, options = {}, _isRetry = false) {
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), options.timeoutMs ?? 30000);

  try {
    const token = tokenStorage.getAccess();
console.log(">>> FETCH", `${BASE_URL}${API_PREFIX}${endpoint}`, "token:", token ? "present" : "MISSING");
    const response = await fetch(`${BASE_URL}${API_PREFIX}${endpoint}`, {
      credentials: "include",
      ...options,
      signal:  controller.signal,
      headers: { ...authHeaders(token), ...options.headers },
    });

    let data = null;
    try { data = await response.json(); } catch { data = null; }

    if (response.status === 401 && !_isRetry) {
      // Auth endpoints (login, verify-otp, etc.) return 401 for wrong credentials —
      // that is NOT a session expiry. Only attempt refresh for protected endpoints.
      const isAuthEndpoint = endpoint.startsWith("/auth/");
      if (!isAuthEndpoint) {
        clearTimeout(timeout);
        const newToken = await attemptTokenRefresh(token);
        if (newToken) return request(endpoint, options, true);
        return { success: false, data: null, error: "Session expired. Please log in again." };
      }
      // For auth endpoints, fall through to the generic !response.ok handler below
      // so the real backend error (e.g. "Incorrect email or password.") is shown.
    }

    if (response.status === 403) {
      return {
        status: 403,
        success: false,
        data:    null,
        error:   data?.detail || "You don't have permission to access this resource.",
      };
    }

    if (!response.ok) {
      // 🔍 DEBUG: always log the full error body so 422 details are visible
      const detail = data?.detail;
      if (detail?.code !== "nearby_duplicate_confirmation_required") {
        console.error(`[API Error ${response.status}] ${endpoint}:`, JSON.stringify(data, null, 2));
      }
      return {
        success: false,
        data:    null,
        status:  response.status,
        detail,
        error:   data?.error || (typeof detail === "string" ? detail : detail?.message) || `Request failed (${response.status})`,
      };
    }

    if ((data?.success ?? true) && options.method !== "GET") invalidateMutation(endpoint);
    return {
      success: data?.success ?? true,
      data:    data?.data ?? data,
      error:   data?.error ?? null,
    };
  } catch (err) {
    if (err.name === "AbortError") {
      return { success: false, data: null, error: "Request timed out. Please try again." };
    }
    return { success: false, data: null, status: 0, error: "Network error. Check that the backend is running." };
  } finally {
    clearTimeout(timeout);
  }
}

// ── Raw request — for 202 polling (usePipeline) ───────────────────────────────
export async function requestRaw(endpoint, options = {}, _isRetry = false) {
  const controller = new AbortController();
  const timeout    = setTimeout(() => controller.abort(), 30000);

  try {
    const token = tokenStorage.getAccess();

    const response = await fetch(`${BASE_URL}${API_PREFIX}${endpoint}`, {
      credentials: "include",
      ...options,
      signal:  controller.signal,
      headers: { ...authHeaders(token), ...options.headers },
    });

    let data = null;
    try { data = await response.json(); } catch { data = null; }

    const s = response.status;

    if (s === 401 && !_isRetry) {
      const isAuthEndpoint = endpoint.startsWith("/auth/");
      if (!isAuthEndpoint) {
        clearTimeout(timeout);
        const nt = await attemptTokenRefresh(token);
        if (nt) return requestRaw(endpoint, options, true);
        return { success: false, data: null, error: "Session expired.", status: 401, retryable: false };
      }
    }

    if (s === 202) {
      return { success: false, data: data?.data ?? null, error: data?.detail || "Processing…", status: s, retryable: true };
    }

    if (!response.ok) {
      return { success: false, data: null, error: data?.error || data?.detail || `Request failed (${s})`, status: s, retryable: false };
    }

    return { success: data?.success ?? true, data: data?.data ?? data, error: null, status: s, retryable: false };
  } catch (err) {
    return { success: false, data: null, error: err.name === "AbortError" ? "Request timed out." : "Network error", status: 0, retryable: false };
  } finally {
    clearTimeout(timeout);
  }
}

// ── Public api object ─────────────────────────────────────────────────────────
export const api = {
  get:    (url, options = {}) => {
    const load = () => request(url, { method: "GET", ...options });
    if (url.startsWith("/auth/") || options.cache === "no-store" || url.startsWith("/reports/submission/")) return load();
    syncCacheOwner();
    return cachedRequest(url, load);
  },
  post: (url, body, h = {}) => {
    const isForm = body instanceof URLSearchParams;
    return request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...h },
      body: isForm ? body : JSON.stringify(body),
    });
  },
  put:    (url, body)         => request(url, { method: "PUT",   headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  patch:  (url, body)         => request(url, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  delete: (url, body)         => request(url, body
    ? { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : { method: "DELETE" }),

  /**
   * download() — GET a binary response (blob) with full auth-refresh support.
   * Mirrors upload() exactly, substituting response.blob() for response.json().
   * Use for any endpoint that returns non-JSON (CSV, PDF, binary).
   */
  download: async (url, _isRetry = false) => {
    const controller = new AbortController();
    const timeout    = setTimeout(() => controller.abort(), 30000);

    try {
      const token = tokenStorage.getAccess();

      const response = await fetch(`${BASE_URL}${API_PREFIX}${url}`, {
        method:      "GET",
        credentials: "include",
        signal:      controller.signal,
        headers:     { ...authHeaders(token) },
      });

      if (response.status === 401 && !_isRetry) {
        clearTimeout(timeout);
        const nt = await attemptTokenRefresh(token);
        if (nt) return api.download(url, true);
        return { success: false, error: "Session expired. Please log in again." };
      }

      if (!response.ok) {
        let errMsg = `Download failed (${response.status})`;
        try {
          const errData = await response.json();
          errMsg = errData?.error || errData?.detail || errMsg;
        } catch { /* response body is not JSON — use status-based message */ }
        return { success: false, error: errMsg };
      }

      const blob = await response.blob();
      return { success: true, blob };
    } catch (err) {
      return {
        success: false,
        error:   err.name === "AbortError"
          ? "Download timed out. Please try again."
          : "Network error during download. Check backend connection.",
      };
    } finally {
      clearTimeout(timeout);
    }
  },

  /**
   * upload() — multipart/form-data
   * 120s timeout: ML inference on CPU can take 30-90s on large images.
   * ⚠️ Never set Content-Type manually — browser sets it with the boundary.
   */
  upload: async (url, formData, _isRetry = false) => {
    const controller = new AbortController();
    const timeout    = setTimeout(() => controller.abort(), 120000);

    try {
      const token = tokenStorage.getAccess();

      const response = await fetch(`${BASE_URL}${API_PREFIX}${url}`, {
        method:      "POST",
        credentials: "include",
        signal:      controller.signal,
        headers:     { ...authHeaders(token) },
        body:        formData,
      });

      let data = null;
      try { data = await response.json(); } catch { data = null; }

      if (response.status === 401 && !_isRetry) {
        clearTimeout(timeout);
        const nt = await attemptTokenRefresh(token);
        if (nt) return api.upload(url, formData, true);
        return { success: false, data: null, error: "Session expired. Please log in again." };
      }

      if (!response.ok) {
        console.error(`[API Error ${response.status}] ${url}:`, data);
        return { success: false, data: null, error: data?.error || data?.detail || `Upload failed (${response.status})` };
      }

      invalidateMutation(url);
      return { success: true, data: data?.data ?? data, error: null };
    } catch (err) {
      return {
        success: false,
        data:    null,
        error:   err.name === "AbortError"
          ? "Upload timed out. The file may be too large or ML inference is slow."
          : "Network error during upload. Check backend connection.",
      };
    } finally {
      clearTimeout(timeout);
    }
  },
};
