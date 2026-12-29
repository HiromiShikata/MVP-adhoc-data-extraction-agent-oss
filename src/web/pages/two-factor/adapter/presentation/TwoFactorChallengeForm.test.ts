import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TwoFactorChallengeForm } from "./TwoFactorChallengeForm";

describe("TwoFactorChallengeForm", () => {
  it("renders the account, six-digit prompt, recovery toggle, and login link", () => {
    const markup = renderToStaticMarkup(
      createElement(TwoFactorChallengeForm, {
        email: "user@example.invalid",
        error: "",
        onSubmit: () => undefined,
      } as never),
    );
    expect(markup).toContain("データ抽出");
    expect(markup).toContain("確認コード");
    expect(markup).toContain("user@example.invalid");
    expect(markup).toContain("確認コード（6 桁）");
    expect(markup).toContain("リカバリーコードを使う");
    expect(markup).toContain('<a href="/login">ログインに戻る</a>');
  });
});
