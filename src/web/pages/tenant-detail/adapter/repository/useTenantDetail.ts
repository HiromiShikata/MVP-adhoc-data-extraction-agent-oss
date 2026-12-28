import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, send } from "../../../../api";
import type { Tenant } from "../../domain/TenantDetail";
import { notifyTenantChanged } from "./tenantChangedEvent";
export const useTenantDetail = () => {
  const { tenantId } = useParams();
  const [tenant, setTenant] = useState<Tenant>();
  const [invite, setInvite] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  useEffect(() => {
    api<{ tenant: Tenant }>(`/admin/tenants/${tenantId}`).then((response) =>
      setTenant(response.tenant),
    );
  }, [tenantId]);
  const enter = async () => {
    await api(`/admin/tenants/${tenantId}/enter`, { method: "POST" });
    notifyTenantChanged();
  };
  const toggle = async () => {
    if (!tenant) return;
    await api(
      `/admin/tenants/${tenantId}`,
      send("PATCH", { suspended: !tenant.suspended }),
    );
    setTenant({ ...tenant, suspended: !tenant.suspended });
  };
  const inviteOwner = async () => {
    const response = await api<{ invitationUrl: string }>(
      `/admin/tenants/${tenantId}/owners`,
      send("POST", { email, name }),
    );
    const origin =
      (globalThis as { location?: { origin: string } }).location?.origin ?? "";
    setUrl(`${origin}${response.invitationUrl}`);
  };
  return {
    tenant,
    invite,
    setInvite,
    email,
    setEmail,
    name,
    setName,
    url,
    enter,
    toggle,
    inviteOwner,
  };
};
