import { Button } from "../../../../components/ui/button";
import { Card } from "../../../../components/ui/card";
import { Input } from "../../../../components/ui/input";
import type { Tenant } from "../../domain/TenantDetail";

type Props = {
  tenant: Tenant;
  invite: boolean;
  setInvite: (value: boolean) => void;
  email: string;
  setEmail: (value: string) => void;
  name: string;
  setName: (value: string) => void;
  url: string;
  enter: () => void;
  toggle: () => void;
  inviteOwner: () => void;
};
export const TenantDetailView = ({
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
}: Props) => (
  <>
    <div className="page-heading">
      <h1>{tenant.name}</h1>
      <div className="flex gap-2">
        <Button onClick={enter}>テナントに入る</Button>
        <Button variant="destructive" onClick={toggle}>
          {tenant.suspended ? "テナントを再開" : "テナントを停止"}
        </Button>
      </div>
    </div>
    <Card className="grid gap-4 p-4 md:grid-cols-3">
      <div>
        <div className="text-muted-foreground">状態</div>
        <div>{tenant.suspended ? "停止" : "作成前"}</div>
      </div>
      <div>
        <div className="text-muted-foreground">Owner</div>
        <div>未発行</div>
      </div>
      <div>
        <div className="text-muted-foreground">AI の上限</div>
        <div>50 USD / 月</div>
      </div>
    </Card>
    <Card className="p-4">
      <h2>Ownerを発行</h2>
      {!invite ? (
        <Button onClick={() => setInvite(true)}>Owner招待</Button>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <label htmlFor="owner-name">
            Ownerの氏名
            <Input
              id="owner-name"
              aria-label="名前"
              placeholder="氏名"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label htmlFor="owner-email">
            メールアドレス
            <Input
              id="owner-email"
              aria-label="メールアドレス"
              placeholder="メールアドレス"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <div>
            <Button onClick={inviteOwner}>招待</Button>
            {url && (
              <p className="break-all" data-testid="invitation-url">
                {url}
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  </>
);
