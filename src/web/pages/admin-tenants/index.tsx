import {
  TenantCreateDialog,
  TenantList,
} from "./adapter/presentation/TenantList";
import { useAdminTenants } from "./adapter/repository/useAdminTenants";
export const AdminTenantsPage = () => {
  const tenants = useAdminTenants();
  return (
    <>
      <div className="page-heading">
        <h1>テナント一覧</h1>
        <button
          type="button"
          className="button"
          onClick={() => tenants.setOpen(true)}
        >
          テナントを作成
        </button>
      </div>
      <TenantList items={tenants.items} />
      <TenantCreateDialog
        open={tenants.open}
        name={tenants.name}
        setName={tenants.setName}
        onClose={() => tenants.setOpen(false)}
        onCreate={tenants.create}
      />
    </>
  );
};
