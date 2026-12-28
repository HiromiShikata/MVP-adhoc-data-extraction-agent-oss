import { Link } from "react-router-dom";
import { Button } from "../../../../components/ui/button";
import { Card } from "../../../../components/ui/card";
import { Modal } from "../../../../components/ui/dialog";
import { Input } from "../../../../components/ui/input";
import type { Tenant } from "../../domain/Tenant";
export const TenantList = ({ items }: { items: Tenant[] }) => (
  <Card className="overflow-hidden">
    {items.length === 0 ? (
      <div className="empty">テナントはまだありません</div>
    ) : (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>テナント</th>
              <th>状態</th>
              <th>Owner</th>
              <th>ユーザー数</th>
              <th>データ源</th>
              <th>作成日</th>
            </tr>
          </thead>
          <tbody>
            {items.map((tenant) => (
              <tr key={tenant.id}>
                <td>
                  <Link
                    className="text-primary underline"
                    to={`/admin/tenants/${tenant.id}`}
                  >
                    {tenant.name}
                  </Link>
                </td>
                <td>{tenant.suspended ? "停止" : "作成前"}</td>
                <td>{tenant.ownerCount ?? "未発行"}</td>
                <td>{tenant.userCount ?? 1}</td>
                <td>{tenant.dataSourceCount ?? 1}</td>
                <td>{tenant.createdAt ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </Card>
);
export const TenantCreateDialog = ({
  open,
  name,
  setName,
  onClose,
  onCreate,
}: {
  open: boolean;
  name: string;
  setName: (value: string) => void;
  onClose: () => void;
  onCreate: () => void;
}) =>
  open ? (
    <Modal onClose={onClose}>
      <h2>テナント作成</h2>
      <label htmlFor="tenant-name">
        テナント名
        <Input
          id="tenant-name"
          aria-label="テナント名"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <Button onClick={onCreate}>作成</Button>
    </Modal>
  ) : null;
