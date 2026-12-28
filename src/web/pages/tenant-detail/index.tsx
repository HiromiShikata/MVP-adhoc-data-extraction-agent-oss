import { TenantDetailView } from "./adapter/presentation/TenantDetailView";
import { useTenantDetail } from "./adapter/repository/useTenantDetail";
export const TenantDetailPage = () => {
  const detail = useTenantDetail();
  if (!detail.tenant) return <p>読み込み中…</p>;
  return <TenantDetailView {...detail} tenant={detail.tenant} />;
};
