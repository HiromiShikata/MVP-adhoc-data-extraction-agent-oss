import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";

export type RoleCreateRow = {
  code: string;
  label: string;
  kind: "dataSource" | "tenant";
  checked: boolean;
  scopeValue: string;
};

export type RoleCreateDataSource = { id: string; name: string };

export const RoleCreateForm = ({
  name,
  rows,
  dataSources,
  specificDataSourceAvailable,
  sourcesErrorMessage,
  canSave,
  onNameChange,
  onCheckedChange,
  onScopeChange,
  onSave,
  onCancel,
}: {
  name: string;
  rows: RoleCreateRow[];
  dataSources: RoleCreateDataSource[];
  specificDataSourceAvailable: boolean;
  sourcesErrorMessage: string | null;
  canSave: boolean;
  onNameChange: (value: string) => void;
  onCheckedChange: (code: string, checked: boolean) => void;
  onScopeChange: (code: string, value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) => (
  <section className="role-create">
    <h1>ロール作成</h1>
    <div className="card">
      {sourcesErrorMessage && <p className="error">{sourcesErrorMessage}</p>}
      <label htmlFor="role-name">
        ロール名
        <Input
          id="role-name"
          aria-label="ロール名"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
        />
      </label>
      <h2>権限と範囲</h2>
      {rows.map((row) => (
        <div className="grant-row" key={row.code}>
          <label>
            <input
              type="checkbox"
              aria-label={row.label}
              checked={row.checked}
              onChange={(event) =>
                onCheckedChange(row.code, event.target.checked)
              }
            />
            {row.label}
          </label>
          {row.kind === "dataSource" ? (
            <select
              aria-label={`${row.label}の範囲`}
              value={row.scopeValue}
              disabled={!row.checked}
              onChange={(event) => onScopeChange(row.code, event.target.value)}
            >
              <option value="all">すべてのデータ源</option>
              {dataSources.map((dataSource) => (
                <option
                  key={dataSource.id}
                  value={dataSource.id}
                  disabled={!specificDataSourceAvailable}
                >
                  {dataSource.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="grant-scope-fixed">テナント全体</span>
          )}
        </div>
      ))}
      <div className="form-actions">
        <Button type="button" variant="outline" onClick={onCancel}>
          キャンセル
        </Button>
        <Button type="button" disabled={!canSave} onClick={onSave}>
          作成
        </Button>
      </div>
    </div>
  </section>
);
