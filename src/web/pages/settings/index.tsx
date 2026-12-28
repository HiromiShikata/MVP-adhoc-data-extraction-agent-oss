import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { permissionItems } from "../../../domain/permission/permissionItems";
import {
  api,
  getTenantSsoSettings,
  saveTenantSsoSettings,
  send,
} from "../../api";
import { Button } from "../../components/ui/button";
import { Modal } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import { SsoSettingsForm } from "./adapter/presentation/SsoSettingsForm";
import { ssoSaveErrorMessage } from "./adapter/presentation/ssoSaveErrorMessage";

type Role = {
  id: string;
  name: string;
  isOwner?: boolean;
  grants: { code: string; dataSourceId: string | null }[];
};
type User = {
  id: string;
  email: string;
  displayName: string;
  suspended: boolean;
};

export const SettingsPage = ({
  kind,
}: {
  kind: "users" | "invitations" | "roles" | "new-role" | "tenant";
}) => {
  const navigate = useNavigate();
  const [roles, setRoles] = useState<Role[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [invitations, setInvitations] = useState<Record<string, unknown>[]>([]);
  const [modal, setModal] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [grants, setGrants] = useState<string[]>([]);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [sso, setSso] = useState({
    issuer: "",
    clientId: "",
    clientSecret: "",
    enforceSso: false,
  });
  const [ssoMessage, setSsoMessage] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (kind === "roles" || kind === "new-role" || kind === "invitations")
      setRoles((await api<{ roles: Role[] }>("/roles")).roles);
    if (kind === "users")
      setUsers((await api<{ users: User[] }>("/users")).users);
    if (kind === "tenant") {
      const me = await api<{ user: { tenantId: string | null } }>("/auth/me");
      setTenantId(me.user.tenantId);
      const settings = await getTenantSsoSettings();
      setSso({
        issuer: settings.issuer ?? "",
        clientId: settings.clientId ?? "",
        clientSecret: "",
        enforceSso: settings.enforceSso ?? false,
      });
    }
    if (kind === "invitations")
      setInvitations(
        (await api<{ invitations: Record<string, unknown>[] }>("/invitations"))
          .invitations,
      );
  }, [kind]);
  useEffect(() => {
    load();
  }, [load]);
  const permissionLabel = (code: string) =>
    code === "requests.create-and-view" ? "依頼の作成と閲覧" : code;
  if (kind === "new-role")
    return (
      <section>
        <h1>ロール作成</h1>
        <label htmlFor="role-name">
          ロール名
          <Input
            id="role-name"
            aria-label="ロール名"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {permissionItems.map((item) => (
          <label key={item.code}>
            <input
              type="checkbox"
              aria-label={permissionLabel(item.code)}
              checked={grants.includes(item.code)}
              onChange={(e) =>
                setGrants((old) =>
                  e.target.checked
                    ? [...old, item.code]
                    : old.filter((x) => x !== item.code),
                )
              }
            />
            {permissionLabel(item.code)}
          </label>
        ))}
        <Button
          onClick={async () => {
            await api(
              "/roles",
              send("POST", {
                name,
                grants: grants.map((code) => ({ code, dataSourceId: null })),
              }),
            );
            navigate("/settings/roles");
          }}
        >
          保存
        </Button>
      </section>
    );
  const title =
    kind === "users"
      ? "ユーザー"
      : kind === "invitations"
        ? "招待"
        : kind === "tenant"
          ? "テナント設定"
          : "ロール";
  if (kind === "tenant" && tenantId)
    return (
      <section>
        <div className="page-heading">
          <h1>テナント設定</h1>
        </div>
        <SsoSettingsForm
          loginUrl={`/api/sso/${tenantId}/start`}
          {...sso}
          onIssuerChange={(issuer) => setSso((old) => ({ ...old, issuer }))}
          onClientIdChange={(clientId) =>
            setSso((old) => ({ ...old, clientId }))
          }
          onClientSecretChange={(clientSecret) =>
            setSso((old) => ({ ...old, clientSecret }))
          }
          onEnforceSsoChange={(enforceSso) =>
            setSso((old) => ({ ...old, enforceSso }))
          }
          message={ssoMessage}
          onSave={async () => {
            setSsoMessage(
              ssoSaveErrorMessage(await saveTenantSsoSettings(sso)),
            );
          }}
        />
      </section>
    );
  return (
    <section>
      <div className="page-heading">
        <h1>{title}</h1>
        {kind === "roles" && (
          <Button onClick={() => navigate("/settings/roles/new")}>
            ロールを作成
          </Button>
        )}
        {kind === "invitations" && (
          <Button
            onClick={async () => {
              setRoles((await api<{ roles: Role[] }>("/roles")).roles);
              setModal(true);
            }}
          >
            招待を発行
          </Button>
        )}
      </div>
      {kind === "roles" &&
        roles.map((role) => (
          <div className="card" key={role.id}>
            {role.name}
          </div>
        ))}
      {kind === "users" &&
        users.map((user) => (
          <div className="card" key={user.id}>
            {user.displayName} / {user.email}
          </div>
        ))}
      {kind === "invitations" &&
        invitations.map((invitation) => (
          <div className="card" key={String(invitation.id ?? invitation.email)}>
            {String(invitation.email ?? "招待")}
          </div>
        ))}
      {modal && (
        <Modal onClose={() => setModal(false)}>
          <h2>招待を発行</h2>
          <label htmlFor="invite-email">
            メールアドレス
            <Input
              id="invite-email"
              aria-label="メールアドレス"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label htmlFor="invite-name">
            名前
            <Input
              id="invite-name"
              aria-label="名前"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {roles
            .filter((r) => !r.isOwner)
            .map((role) => (
              <label key={role.id}>
                <input
                  type="checkbox"
                  aria-label={role.name}
                  checked={roleIds.includes(role.id)}
                  onChange={(e) =>
                    setRoleIds((old) =>
                      e.target.checked
                        ? [...old, role.id]
                        : old.filter((x) => x !== role.id),
                    )
                  }
                />
                {role.name}
              </label>
            ))}
          <Button
            onClick={async () => {
              const result = await api<{ invitationUrl: string }>(
                "/invitations",
                send("POST", { email, name, roleIds }),
              );
              setModal(false);
              setEmail("");
              setName("");
              setRoleIds([]);
              await load();
              const el = document.createElement("div");
              el.id = "invitation-result";
              el.dataset.testid = "invitation-url";
              el.textContent = result.invitationUrl;
              document.querySelector("main")?.append(el);
            }}
          >
            招待
          </Button>
        </Modal>
      )}
    </section>
  );
};
