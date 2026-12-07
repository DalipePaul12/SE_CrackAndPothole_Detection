/**
 * App.jsx  —  FIXED WITH SIDEBAR LAYOUTS
 */

import { Routes, Route, Navigate, useLocation, useParams, useNavigate, Outlet } from "react-router-dom";
import { lazy, Suspense, useState } from "react";
import "./index.css";

import { getDefaultRoute } from "./hooks/useAuth";
import ScrollToTop from "./components/ScrollToTop.jsx";
import Navbar      from "./components/Navbar.jsx";
import { NotificationProvider } from "./pages/Contexts/NotificationContext.jsx";
import { useAuthContext }        from "./pages/Contexts/AuthContext.jsx";

// Layouts
import UserLayout        from "./components/UserLayout.jsx";
import AdminLayout       from "./components/AdminLayout.jsx";
import ContractorLayout  from "./components/ContractorLayout.jsx";

// Landing
import HomePage  from "./pages/LandingPage/HomePage.jsx";
import AboutPage from "./pages/LandingPage/AboutPage.jsx";

// Inside App — User
import Dashboard       from "./pages/Inside-App-User/Dashboard.jsx";
import AllReports      from "./pages/Inside-App-User/AllReports.jsx";
import MapView         from "./pages/Inside-App-User/MapView.jsx";
import MyProfile       from "./pages/Inside-App-User/MyProfile.jsx";
import MySubmissions   from "./pages/Inside-App-User/MySubmissions.jsx";
import ProjectTracking from "./pages/ProjectTracking.jsx";
import Notifications   from "./pages/Inside-App-User/Notifications.jsx";
import Settings        from "./pages/Inside-App-User/Settings.jsx";

// Inside App — Contractor
import ContractorDashboard         from "./pages/Inside-App-Contractor/ContractorDashboard.jsx";
import ContractorAssignedProjects  from "./pages/Inside-App-Contractor/ContractorAssignedProjects.jsx";
import ContractorMapView from "./pages/Inside-App-Contractor/ContractorMapView.jsx";
import ContractorCompletedProjects from "./pages/Inside-App-Contractor/ContractorCompletedProjects.jsx";
import ContractorProjectDetail     from "./pages/Inside-App-Contractor/ContractorProjectDetail.jsx";
import ContractorNotifications     from "./pages/Inside-App-Contractor/ContractorNotifications.jsx";
import ContractorProfile           from "./pages/Inside-App-Contractor/ContractorProfile.jsx";

// Inside App — Admin
import AdminPanel          from "./pages/Inside-App-Admin/AdminPanel.jsx";
import AdminAllReports     from "./pages/Inside-App-Admin/AdminAllReports.jsx";
import AdminMapView        from "./pages/Inside-App-Admin/AdminMapView.jsx";
import AdminManageRequests from "./pages/Inside-App-Admin/AdminManageRequests.jsx";
import AdminManageReports  from "./pages/Inside-App-Admin/AdminManageReports.jsx";
import AdminStreetReports  from "./pages/Inside-App-Admin/AdminStreetReports.jsx";
import AdminSettings       from "./pages/Inside-App-Admin/AdminSettings.jsx";
import AdminUserManagement from "./pages/Inside-App-Admin/AdminUserManagement.jsx";
import AdminAuditLogs      from "./pages/Inside-App-Admin/AdminAuditLogs.jsx";

// Errors
// Errors
import NotFound from "./pages/NotFound.jsx";

// Legacy share-link support: old copied links used /reports/:id, which was
// never a real route. This redirects them to the correct deep link so links
// shared before the handleShare fix still work.
function ReportRedirect() {
  const { id } = useParams();
  return <Navigate to={`/dashboard/submissions?report_id=${id}&tab=details`} replace />;
}
// ─── Route guards ─────────────────────────────────────────────────────────────

function LoginRedirect() {
  const { pathname, search, hash } = useLocation();
  const { isLoading } = useAuthContext();
  if (isLoading) return (
    <div role="status" aria-label="Loading dashboard" style={{ display: "grid", gridTemplateColumns: "18% 1fr", minHeight: "100vh" }}>
      <div style={{ background: "var(--surface, #192920)" }} />
      <div style={{ borderTop: "4rem solid var(--surface, #192920)", marginLeft: 2 }} />
    </div>
  );
  return <Navigate to={"/?redirect=" + encodeURIComponent(pathname + search + hash)} replace />;
}

function PrivateRoute({ children }) {
  const { isAuthenticated, user } = useAuthContext();
  if (!isAuthenticated) return <LoginRedirect />;
  const home = getDefaultRoute(user.role);
  return home === "/dashboard" ? children : <Navigate to={home} replace />;
}

function AdminRoute({ children }) {
  const { isAuthenticated, user } = useAuthContext();
  if (!isAuthenticated) return <LoginRedirect />;
  if (user?.role !== "admin" && user?.role !== "superadmin") return <Navigate to={getDefaultRoute(user.role)} replace />;
  return children;
}

function SuperAdminRoute({ children }) {
  const { isAuthenticated, user } = useAuthContext();
  if (!isAuthenticated)            return <LoginRedirect />;
  if (user?.role !== "superadmin") return <Navigate to="/adminpanel" replace />;
  return children;
}

function ContractorRoute({ children }) {
  const { isAuthenticated, user } = useAuthContext();
  if (!isAuthenticated)            return <LoginRedirect />;
  if (user?.role !== "contractor") return <Navigate to={getDefaultRoute(user.role)} replace />;
  return children;
}

// ─── Layout wrappers with auth guards ─────────────────────────────────────────

/** UserLayout with auth guard */
function UserLayoutGuard() {
  return (
    <PrivateRoute>
      <UserLayout>
        <Outlet />
      </UserLayout>
    </PrivateRoute>
  );
}

/** AdminLayout with auth guard */
function AdminLayoutGuard() {
  return (
    <AdminRoute>
      <AdminLayout>
        <Outlet />
      </AdminLayout>
    </AdminRoute>
  );
}

/** ContractorLayout with auth guard */
function ContractorLayoutGuard() {
  return (
    <ContractorRoute>
      <ContractorLayout>
        <Outlet />
      </ContractorLayout>
    </ContractorRoute>
  );
}

// ─── App shell ────────────────────────────────────────────────────────────────

function AppShell({ showLogin, showSignUp, setShowLogin, setShowSignUp }) {
  const location = useLocation();
  const navigate = useNavigate();
  const loginRedirect = location.pathname === "/" && new URLSearchParams(location.search).has("redirect");

  function updateLogin(open) {
    setShowLogin(open);
    if (!open && loginRedirect) navigate("/", { replace: true });
  }

  const hideNavbar =
    location.pathname.startsWith("/dashboard")      ||
    location.pathname.startsWith("/adminpanel")     ||
    location.pathname.startsWith("/contractorpanel");

  return (
    <>
      <ScrollToTop />

      {!hideNavbar && (
        <Navbar
          showLogin={showLogin || loginRedirect}
          showSignUp={showSignUp}
          setShowLogin={updateLogin}
          setShowSignUp={setShowSignUp}
        />
      )}

      <NotificationProvider>
        <Routes>
          {/* ── Landing (no sidebar) ───────────────────────────────────── */}
          <Route path="/"      element={<HomePage onGetStarted={() => setShowSignUp(true)} />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/reports/:id" element={<ReportRedirect />} />

          {/* ── User dashboard WITH sidebar layout ─────────────────────── */}
          <Route element={<UserLayoutGuard />}>
            <Route path="/dashboard"                              element={<Dashboard />} />
            <Route path="/dashboard/reports"                      element={<AllReports />} />
            <Route path="/dashboard/mapview"                      element={<MapView />} />
            <Route path="/dashboard/profile"                      element={<MyProfile />} />
            <Route path="/dashboard/submissions"                  element={<MySubmissions />} />
            <Route path="/dashboard/submissions/:reportId/track"  element={<ProjectTracking />} />
            <Route path="/dashboard/notifications"                element={<Notifications />} />
            <Route path="/dashboard/settings"                     element={<Settings />} />
          </Route>

          {/* ── Admin panel WITH sidebar layout ────────────────────────── */}
          <Route element={<AdminLayoutGuard />}>
            <Route path="/adminpanel"               element={<AdminPanel />} />
            <Route path="/adminpanel/reports"       element={<AdminAllReports />} />
            <Route path="/adminpanel/notifications" element={<Notifications admin />} />
            <Route path="/adminpanel/map"           element={<AdminMapView />} />
            <Route path="/adminpanel/requests"      element={<AdminManageRequests />} />
            <Route path="/adminpanel/managereports" element={<AdminManageReports />} />
            <Route path="/adminpanel/managestreets" element={<AdminStreetReports />} />
            <Route path="/adminpanel/settings"      element={<AdminSettings />} />
            {/* Superadmin-only — 3-layer guard: sidebar hidden + route guard + backend require_superadmin */}
            <Route
              path="/adminpanel/users"
              element={<SuperAdminRoute><AdminUserManagement /></SuperAdminRoute>}
            />
            <Route
              path="/adminpanel/audit-logs"
              element={<SuperAdminRoute><AdminAuditLogs /></SuperAdminRoute>}
            />
          </Route>

          {/* ── Contractor panel WITH sidebar layout ───────────────────── */}
          <Route element={<ContractorLayoutGuard />}>
            <Route path="/contractorpanel/dashboard"           element={<ContractorDashboard />} />
            <Route path="/contractorpanel/projects"            element={<ContractorAssignedProjects />} />
            <Route path="/contractorpanel/map"                 element={<ContractorMapView />} />
            <Route path="/contractorpanel/projects/:projectId" element={<ContractorProjectDetail />} />
            <Route path="/contractorpanel/completed"           element={<ContractorCompletedProjects />} />
            <Route path="/contractorpanel/notifications"       element={<ContractorNotifications />} />
            <Route path="/contractorpanel/profile"             element={<ContractorProfile />} />
          </Route>

          {/* ── Fallback — must stay last ───────────────────────────────── */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </NotificationProvider>
    </>
  );
}

const SystemSample = import.meta.env.DEV ? lazy(() => import("./dev/SystemSample")) : null;

function App() {
  const location = useLocation();
  const [showLogin,  setShowLogin]  = useState(false);
  const [showSignUp, setShowSignUp] = useState(false);

  if (import.meta.env.DEV && location.pathname === "/dev/design-system") {
    return <Suspense fallback={<p role="status">Loading design system...</p>}><SystemSample /></Suspense>;
  }

  return (
    <AppShell
      showLogin={showLogin}
      showSignUp={showSignUp}
      setShowLogin={setShowLogin}
      setShowSignUp={setShowSignUp}
    />
  );
}

export default App;
