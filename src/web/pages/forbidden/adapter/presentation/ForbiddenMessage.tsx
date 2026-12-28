import { Link } from "react-router-dom";
import { Button } from "../../../../components/ui/button";
import { Card } from "../../../../components/ui/card";
export const ForbiddenMessage = () => (
  <section>
    <h1>権限がありません</h1>
    <Card className="flex min-h-56 flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="text-4xl" aria-hidden="true">
        🔒
      </div>
      <h2 className="m-0 text-foreground">この画面を開く権限がありません</h2>
      <p className="m-0 text-muted-foreground">権限はOwnerが設定します。</p>
      <Button variant="outline" asChild>
        <Link to="/requests">依頼一覧へ戻る</Link>
      </Button>
    </Card>
  </section>
);
