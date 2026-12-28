import { useCallback, useEffect, useState } from "react";
import { api, send } from "../../../../api";
import type { Tenant } from "../../domain/Tenant";
export const useAdminTenants = () => {
  const [items, setItems] = useState<Tenant[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const load = useCallback(() => {
    api<{ tenants: Tenant[] }>("/admin/tenants").then((response) =>
      setItems(response.tenants),
    );
  }, []);
  useEffect(load, [load]);
  const create = async () => {
    await api("/admin/tenants", send("POST", { name }));
    setName("");
    setOpen(false);
    load();
  };
  return { items, open, name, setOpen, setName, create };
};
