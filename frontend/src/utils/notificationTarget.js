export function notificationTarget(path, role) {
  if (!path?.startsWith("/") || path.startsWith("//") || /[\\\s]/.test(path)) return null;

  const url = new URL(path, window.location.origin);
  const prefix = role === "contractor"
    ? "/contractorpanel"
    : role === "admin" || role === "superadmin" ? "/adminpanel" : "/dashboard";
  if (url.origin !== window.location.origin ||
    (url.pathname !== prefix && !url.pathname.startsWith(prefix + "/"))) return null;

  return url.pathname + url.search + url.hash;
}
