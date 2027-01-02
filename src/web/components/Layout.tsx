import { type ReactNode, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api";
import { twoFactorEnabled } from "../twoFactorFeatureFlag";

type Me = {
  name: string;
  tenantName: string | null;
  isSuperAdmin: boolean;
  roleNames: string[];
  permissions: { code: string }[];
};
const menu = [
  ["依頼一覧", "/requests"],
  ["新規依頼", "/requests/new"],
  ["整備の依頼", "/spot-support", "spot-support.handle"],
  ["データ源", "/sources", "data-sources.manage"],
  ["ルールと用語", "/rules", "rules-and-terms.manage"],
] as const;
const settingsMenu = [
  ["ユーザー", "/settings/users", "users.manage"],
  ["招待", "/settings/invitations", "invitations.issue"],
  ["ロール", "/settings/roles", "roles.manage"],
  ["テナント設定", "/settings/tenant", "tenant-settings.manage"],
] as const;
export const Layout = ({ me, children }: { me: Me; children?: ReactNode }) => {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const logout = async () => {
    await api("/auth/logout", { method: "POST" });
    navigate("/login");
  };
  const tenantSelected = Boolean(me.tenantName);
  const linkClass = (path: string) =>
    location.pathname === path ? "bg-white/20" : "";
  return (
    <div className="shell">
      <header className="topbar">
        <button
          type="button"
          className="menu-button"
          onClick={() => setOpen(!open)}
          aria-label="メニュー"
        >
          ☰
        </button>
        <Link
          className="brand"
          to={tenantSelected ? "/requests" : "/admin/tenants"}
        >
          データ抽出
        </Link>
        <span className="tenant-title">{me.tenantName ?? "全テナント"}</span>
        <div className="account">
          <span>{me.name}</span>
          <b>
            {me.isSuperAdmin ? "SuperAdmin" : (me.roleNames[0] ?? "ユーザー")}
          </b>
          <button type="button" onClick={logout} aria-label="ログアウト">
            ログアウト
          </button>
        </div>
      </header>
      <aside className={open ? "sidebar open" : "sidebar"}>
        {tenantSelected &&
          menu
            .filter(
              ([, , permission]) =>
                !permission ||
                me.isSuperAdmin ||
                me.permissions.some((item) => item.code === permission),
            )
            .map(([label, path]) => (
              <Link
                className={linkClass(path)}
                key={path}
                to={path}
                onClick={() => setOpen(false)}
              >
                <i>•</i>
                {label}
              </Link>
            ))}
        {tenantSelected &&
          settingsMenu
            .filter(
              ([, , permission]) =>
                me.isSuperAdmin ||
                me.permissions.some((item) => item.code === permission),
            )
            .map(([label, path]) => (
              <Link
                className={linkClass(path)}
                key={path}
                to={path}
                onClick={() => setOpen(false)}
              >
                <i>•</i>
                {label}
              </Link>
            ))}
        {tenantSelected && twoFactorEnabled && (
          <Link
            className={linkClass("/settings/two-factor")}
            to="/settings/two-factor"
            onClick={() => setOpen(false)}
          >
            <i>•</i>二要素認証
          </Link>
        )}
        {tenantSelected && me.isSuperAdmin && (
          <Link className={linkClass("/admin/tenants")} to="/admin/tenants">
            <i>•</i>テナント一覧
          </Link>
        )}
        {me.isSuperAdmin && !tenantSelected && (
          <Link className={linkClass("/admin/tenants")} to="/admin/tenants">
            <i>•</i>テナント一覧
          </Link>
        )}
      </aside>
      <main className="main">{children}</main>
    </div>
  );
};
