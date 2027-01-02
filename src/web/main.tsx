import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./style.css";
import { api } from "./api";
import { Layout } from "./components/Layout";
import { AdminTenantsPage } from "./pages/admin-tenants";
import { ForbiddenPage } from "./pages/forbidden";
import { InvitationPage } from "./pages/invitations";
import { LoginPage } from "./pages/login";
import { RequestDetailPage } from "./pages/request-detail";
import { NewRequestPage } from "./pages/request-new";
import { RequestsPage } from "./pages/requests";
import { RulesPage } from "./pages/rules";
import { SettingsPage } from "./pages/settings";
import { SsoSettingsPage } from "./pages/settings/sso";
import { ssoSettingsScreenEnabled } from "./pages/settings/sso/domain/ssoSettingsScreenEnabled";
import { SourceDetailPage } from "./pages/source-detail";
import { SourcesPage } from "./pages/sources";
import { SpotSupportPage } from "./pages/spot-support";
import { TenantDetailPage } from "./pages/tenant-detail";

type Me = {
  name: string;
  tenantName: string | null;
  isSuperAdmin: boolean;
  roleNames: string[];
  permissions: { code: string }[];
};
const Private = ({ children }: { children: React.ReactNode }) => {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const loadMe = useCallback(() => {
    api<{ user: Me }>("/auth/me")
      .then((r) => setMe(r.user))
      .catch(() => setMe(null))
      .finally(() => setReady(true));
  }, []);
  useEffect(() => {
    loadMe();
    window.addEventListener("tenant-changed", loadMe);
    return () => window.removeEventListener("tenant-changed", loadMe);
  }, [loadMe]);
  if (!ready) return <div className="center">読み込み中…</div>;
  if (!me) return <Navigate to="/login" replace />;
  return <Layout me={me}>{children}</Layout>;
};
const PermissionRoute = ({
  permission,
  children,
}: {
  permission: string;
  children: React.ReactNode;
}) => {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api<{ user: Me }>("/auth/me").then((response) => setMe(response.user));
  }, []);
  if (!me) return <div className="center">読み込み中…</div>;
  return me.isSuperAdmin ||
    me.permissions.some((item) => item.code === permission) ? (
    children
  ) : (
    <Navigate to="/forbidden" replace />
  );
};
const SuperAdminRoute = ({ children }: { children: React.ReactNode }) => {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api<{ user: Me }>("/auth/me").then((response) => setMe(response.user));
  }, []);
  if (!me) return <div className="center">読み込み中…</div>;
  return me.isSuperAdmin ? children : <Navigate to="/forbidden" replace />;
};
const ssoSettingsScreenOn = ssoSettingsScreenEnabled(
  import.meta.env.VITE_SSO_SETTINGS_SCREEN,
);
const ssoSettingsPath = ssoSettingsScreenOn
  ? "/settings/sso"
  : "/settings/tenant";
const legacySsoSettingsPath = ssoSettingsScreenOn
  ? "/settings/tenant"
  : "/settings/sso";
const App = () => (
  <BrowserRouter>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/invitations/:token" element={<InvitationPage />} />
      <Route
        path="*"
        element={
          <Private>
            <Routes>
              <Route path="/requests" element={<RequestsPage />} />
              <Route path="/requests/new" element={<NewRequestPage />} />
              <Route
                path="/requests/:requestId"
                element={<RequestDetailPage />}
              />
              <Route
                path="/spot-support"
                element={
                  <PermissionRoute permission="spot-support.handle">
                    <SpotSupportPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="/sources"
                element={
                  <PermissionRoute permission="data-sources.manage">
                    <SourcesPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="/sources/:sourceId"
                element={
                  <PermissionRoute permission="data-sources.manage">
                    <SourceDetailPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="/rules"
                element={
                  <PermissionRoute permission="rules-and-terms.manage">
                    <RulesPage />
                  </PermissionRoute>
                }
              />
              <Route
                path="/admin/tenants"
                element={
                  <SuperAdminRoute>
                    <AdminTenantsPage />
                  </SuperAdminRoute>
                }
              />
              <Route
                path="/admin/tenants/:tenantId"
                element={
                  <SuperAdminRoute>
                    <TenantDetailPage />
                  </SuperAdminRoute>
                }
              />
              <Route path="/forbidden" element={<ForbiddenPage />} />
              <Route
                path="/settings/users"
                element={
                  <PermissionRoute permission="users.manage">
                    <SettingsPage kind="users" />
                  </PermissionRoute>
                }
              />
              <Route
                path="/settings/invitations"
                element={
                  <PermissionRoute permission="invitations.issue">
                    <SettingsPage kind="invitations" />
                  </PermissionRoute>
                }
              />
              <Route
                path="/settings/roles"
                element={
                  <PermissionRoute permission="roles.manage">
                    <SettingsPage kind="roles" />
                  </PermissionRoute>
                }
              />
              <Route
                path="/settings/roles/new"
                element={
                  <PermissionRoute permission="roles.manage">
                    <SettingsPage kind="new-role" />
                  </PermissionRoute>
                }
              />
              <Route
                path={ssoSettingsPath}
                element={
                  <PermissionRoute permission="tenant-settings.manage">
                    {ssoSettingsScreenOn ? (
                      <SsoSettingsPage />
                    ) : (
                      <SettingsPage kind="tenant" />
                    )}
                  </PermissionRoute>
                }
              />
              <Route
                path={legacySsoSettingsPath}
                element={<Navigate to={ssoSettingsPath} replace />}
              />
              <Route path="*" element={<Navigate to="/requests" replace />} />
            </Routes>
          </Private>
        }
      />
    </Routes>
  </BrowserRouter>
);
createRoot(document.getElementById("root") as HTMLElement).render(<App />);
