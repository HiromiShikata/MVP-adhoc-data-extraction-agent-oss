import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const reactHookState = vi.hoisted(() => ({
  code: "",
  effect: undefined as (() => void) | undefined,
  setCode: vi.fn(),
}));

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useEffect: (effect: () => void) => {
      reactHookState.effect = effect;
    },
    useState: () => [reactHookState.code, reactHookState.setCode],
  };
});

import { TwoFactorSettingsView } from "./TwoFactorSettingsView";

describe("TwoFactorSettingsView", () => {
  beforeEach(() => {
    reactHookState.code = "";
    reactHookState.effect = undefined;
    reactHookState.setCode.mockReset();
  });

  it("renders the QR target, grouped key, ten recovery codes, and actions", () => {
    const markup = renderToStaticMarkup(
      createElement(TwoFactorSettingsView, {
        status: { enabled: false },
        setup: {
          secret: "JBSWY3DPEHPK3PXP",
          otpauthUri: "otpauth://totp/example",
          recoveryCodes: [
            "a7k2-9mzq",
            "p4w8-2nrt",
            "c3xd-6hue",
            "m9b5-7kvy",
            "e1r0-4ztj",
            "q8g6-0wsa",
            "h5lf-3cnp",
            "t2yi-8dbx",
            "j6ua-1eng",
            "r7vo-5kzh",
          ],
        },
        error: "",
        onEnable: () => undefined,
        onDisable: () => undefined,
      } as never),
    );
    expect(markup).toContain("1 認証アプリで読み取る");
    expect(markup).toContain('data-testid="totp-qr"');
    expect(markup).toContain("設定キー");
    expect(markup).toContain('data-testid="totp-secret"');
    expect(markup).toContain("JBSW Y3DP EHPK 3PXP");
    expect(markup).toContain("2 確認コードを入力");
    expect(markup).toContain("確認コード（6 桁）");
    expect(markup).toContain("3 リカバリーコード");
    expect(markup).toContain('data-testid="recovery-codes"');
    expect(markup).toContain("コピー");
    expect(markup).toContain("印刷");
  });

  it("renders the recovery-code-capable disable label when enabled", () => {
    const markup = renderToStaticMarkup(
      createElement(TwoFactorSettingsView, {
        status: { enabled: true },
        setup: null,
        error: "",
        onEnable: () => undefined,
        onDisable: () => undefined,
      } as never),
    );
    expect(markup).toContain("確認コード（6 桁）またはリカバリーコード");
    expect(markup).toContain("解除");
  });

  it("clears a recovery code when the view returns to enrollment", () => {
    reactHookState.code = "a7k2-9mzq";

    renderToStaticMarkup(
      createElement(TwoFactorSettingsView, {
        status: { enabled: false },
        setup: {
          secret: "JBSWY3DPEHPK3PXP",
          otpauthUri: "otpauth://totp/example",
          recoveryCodes: [],
        },
        error: "",
        onEnable: () => undefined,
        onDisable: () => undefined,
      } as never),
    );

    reactHookState.effect?.();

    expect(reactHookState.setCode).toHaveBeenCalledWith("");
  });
});
