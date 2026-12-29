import { expect, test } from "@playwright/test";
import { totpCodeForStep, totpStepAt } from "../src/domain/totp/totp";

const enabled = process.env.E2E_TWO_FACTOR === "on";
const configured = [
  process.env.E2E_BASE_URL,
  process.env.E2E_EMAIL,
  process.env.E2E_PASSWORD,
].every(Boolean);
const email = process.env.E2E_EMAIL ?? "";
const password = process.env.E2E_PASSWORD ?? "";

test.describe("two-factor authentication", () => {
  test.skip(
    !configured || !["on", "off"].includes(process.env.E2E_TWO_FACTOR ?? ""),
  );

  test("enrolls, verifies, uses a recovery code, and disables two-factor authentication", async ({
    page,
  }) => {
    test.skip(!enabled);
    await page.goto(`${process.env.E2E_BASE_URL}/login`);
    await page.getByLabel("メールアドレス").fill(email);
    await page.getByLabel("パスワード").fill(password);
    await page.getByRole("button", { name: "ログイン" }).click();
    await expect(page).toHaveURL(/\/requests$/);
    await page.goto(`${process.env.E2E_BASE_URL}/settings/two-factor`);
    await expect(page.getByTestId("totp-qr")).toBeVisible();
    await expect(page.getByTestId("recovery-codes")).toBeVisible();
    const secret =
      (await page.getByTestId("totp-secret").textContent())?.replaceAll(
        " ",
        "",
      ) ?? "";
    const recoveryCodes =
      (await page.getByTestId("recovery-codes").innerText()).match(
        /[a-z0-9]{4}-[a-z0-9]{4}/g,
      ) ?? [];
    const code = await totpCodeForStep(
      secret,
      totpStepAt(Math.floor(Date.now() / 1000)),
    );
    await page.getByLabel("確認コード（6 桁）").fill(code);
    await page.getByRole("button", { name: "登録を完了" }).click();
    await expect(page.getByRole("button", { name: "解除" })).toBeVisible();
    await page.getByRole("button", { name: "ログアウト" }).click();
    await page.getByLabel("メールアドレス").fill(email);
    await page.getByLabel("パスワード").fill(password);
    await page.getByRole("button", { name: "ログイン" }).click();
    await expect(page).toHaveURL(/\/login\/two-factor$/);
    await page
      .getByLabel("確認コード（6 桁）")
      .fill(
        await totpCodeForStep(
          secret,
          totpStepAt(Math.floor(Date.now() / 1000)) + 1,
        ),
      );
    await page.getByRole("button", { name: "確認" }).click();
    await expect(page).not.toHaveURL(/\/login\/two-factor$/);
    await page.getByRole("button", { name: "ログアウト" }).click();
    await page.getByLabel("メールアドレス").fill(email);
    await page.getByLabel("パスワード").fill(password);
    await page.getByRole("button", { name: "ログイン" }).click();
    await page.getByRole("button", { name: "リカバリーコードを使う" }).click();
    await page.getByLabel("リカバリーコード").fill(recoveryCodes[0] ?? "");
    await page.getByRole("button", { name: "確認" }).click();
    await expect(page).not.toHaveURL(/\/login\/two-factor$/);
    await page.goto(`${process.env.E2E_BASE_URL}/settings/two-factor`);
    await page
      .getByLabel("確認コード（6 桁）またはリカバリーコード")
      .fill(recoveryCodes[1] ?? "");
    await page.getByRole("button", { name: "解除" }).click();
    await expect(page.getByTestId("recovery-codes")).toBeVisible();
  });

  test("keeps two-factor disabled when the feature setting is off", async ({
    page,
  }) => {
    test.skip(enabled);
    await page.goto(`${process.env.E2E_BASE_URL}/login`);
    await page.getByLabel("メールアドレス").fill(email);
    await page.getByLabel("パスワード").fill(password);
    await page.getByRole("button", { name: "ログイン" }).click();
    await expect(page).toHaveURL(/\/requests$/);
    await page.goto(`${process.env.E2E_BASE_URL}/settings/two-factor`);
    await expect(page.getByText("認証アプリを登録")).not.toBeVisible();
    await expect(page.getByText("二要素認証")).not.toBeVisible();
  });
});
