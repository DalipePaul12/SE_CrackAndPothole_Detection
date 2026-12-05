import { useEffect, useState } from "react";
import { api, attemptTokenRefresh, BASE_URL, clearSession, saveSession, sessionClaims, tokenStorage, validAccess } from "../api/client";

export function getDefaultRoute(role) {
  if (role === "admin" || role === "superadmin") return "/adminpanel";
  if (role === "contractor")                     return "/contractorpanel/dashboard";
  return "/dashboard";
}

function snapshot() {
  const token = tokenStorage.getAccess();
  const claims = sessionClaims(token);
  let user = null;
  if (validAccess(token)) {
    try { user = JSON.parse(localStorage.getItem("user")); } catch { /* stale cache */ }
    if ((user?.public_id ?? user?.id) !== claims.sub) user = { public_id: claims.sub, role: claims.role };
  }
  return { token, user, isAuthenticated: Boolean(user), isLoading: !user && Boolean(tokenStorage.getRefresh()) };
}

let identity;
function checkIdentity(token) {
  if (identity?.token === token) return identity.promise;
  const promise = api.get("/auth/me", { timeoutMs: 8000 }).then(result => {
    if (tokenStorage.getAccess() !== token) return;
    if (result.success) saveSession(token, null, result.data);
    else if ([401, 403].includes(result.status)) clearSession();
  }).finally(() => { if (identity?.token === token) identity = undefined; });
  identity = { token, promise };
  return promise;
}

let warmed = false;
export function useAuth() {
  const [state, setState] = useState(snapshot);
  const { token, isLoading } = state;
  useEffect(() => {
    const sync = () => setState(snapshot());
    window.addEventListener("session-change", sync);
    window.addEventListener("storage", sync);
    if (!warmed && window.location.pathname === "/") {
      warmed = true;
      fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(8000) }).catch(() => {});
    }
    return () => {
      window.removeEventListener("session-change", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  useEffect(() => {
    if (!token && !isLoading) return;
    let stopped = false;
    let timer;
    const expiry = sessionClaims(token)?.exp * 1000 || 0;
    const renew = async () => {
      clearTimeout(timer);
      if (!tokenStorage.getRefresh()) {
        if (!validAccess(token)) clearSession();
        else timer = setTimeout(renew, Math.max(1, expiry - Date.now()));
        return;
      }
      const result = await attemptTokenRefresh(token);
      if (!stopped && !result && validAccess(token) && tokenStorage.getAccess() === token)
        timer = setTimeout(renew, Math.min(15000, Math.max(1, expiry - Date.now())));
    };
    const delay = expiry - Date.now() - 45000;
    if (delay <= 0) void renew();
    else {
      void checkIdentity(token);
      timer = setTimeout(renew, delay);
    }
    const reconnect = () => { if (expiry - Date.now() <= 45000) void renew(); };
    window.addEventListener("online", reconnect);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", reconnect);
    };
  }, [token, isLoading]);

  return { ...state, saveLogin: saveSession, logout: () => {
    const request = api.post("/auth/logout");
    clearSession();
    return request;
  } };
}
