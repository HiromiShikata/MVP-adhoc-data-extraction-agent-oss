import { expect, test } from "@playwright/test";
import { totpCodeForStep, totpStepAt } from "../src/domain/totp/totp";
import { createTwoFactorOwner } from "./support/two-factor-owner";

test("enrolls, verifies, uses recovery codes, and disables two-factor authentication", async ({
  page,
}, testInfo) => {
  const owner = await createTwoFactorOwner(page);

  await page.getByRole("link", { name: "二要素認証" }).click();
  await expect(page).toHaveURL(/\/settings\/two-factor$/);
  await expect(page.getByTestId("totp-qr")).toBeVisible();
  await expect(page.getByTestId("totp-secret")).toBeVisible();
  await expect(page.getByTestId("recovery-codes")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: testInfo.outputPath("after-two-factor-settings-1280.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({
    path: testInfo.outputPath("after-two-factor-settings-375.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const secret =
    (await page.getByTestId("totp-secret").textContent())?.replaceAll(
      " ",
      "",
    ) ?? "";
  const recoveryCodes =
    (await page.getByTestId("recovery-codes").innerText()).match(
      /[a-z0-9]{4}-[a-z0-9]{4}/g,
    ) ?? [];
  expect(recoveryCodes).toHaveLength(10);

  const enrollmentStep = totpStepAt(Math.floor(Date.now() / 1000));
  await page
    .getByLabel("確認コード（6 桁）", { exact: true })
    .fill(await totpCodeForStep(secret, enrollmentStep));
  await page.getByRole("button", { name: "登録を完了" }).click();
  await expect(page.getByRole("button", { name: "解除" })).toBeVisible();

  await page.getByRole("button", { name: "ログアウト" }).click();
  await page.getByLabel("メールアドレス").fill(owner.email);
  await page.getByLabel("パスワード").fill(owner.password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page).toHaveURL(/\/login\/two-factor$/);
  await expect(
    page.getByLabel("確認コード（6 桁）", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({
    path: testInfo.outputPath("after-two-factor-login-1280.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({
    path: testInfo.outputPath("after-two-factor-login-375.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const loginStep = totpStepAt(Math.floor(Date.now() / 1000)) + 1;
  await page
    .getByLabel("確認コード（6 桁）", { exact: true })
    .fill(await totpCodeForStep(secret, loginStep));
  await page.getByRole("button", { name: "確認" }).click();
  await expect(page).toHaveURL(/\/requests$/);

  await page.getByRole("button", { name: "ログアウト" }).click();
  await page.getByLabel("メールアドレス").fill(owner.email);
  await page.getByLabel("パスワード").fill(owner.password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await page.getByRole("button", { name: "リカバリーコードを使う" }).click();
  await page.getByLabel("リカバリーコード").fill(recoveryCodes[0] as string);
  await page.getByRole("button", { name: "確認" }).click();
  await expect(page).toHaveURL(/\/requests$/);

  await page.getByRole("button", { name: "ログアウト" }).click();
  await page.getByLabel("メールアドレス").fill(owner.email);
  await page.getByLabel("パスワード").fill(owner.password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await page.getByRole("button", { name: "リカバリーコードを使う" }).click();
  await page.getByLabel("リカバリーコード").fill(recoveryCodes[0] as string);
  await page.getByRole("button", { name: "確認" }).click();
  await expect(page.getByText("確認コードが正しくありません")).toBeVisible();
  await page.getByRole("button", { name: "認証アプリのコードを使う" }).click();
  const wrongStep = totpStepAt(Math.floor(Date.now() / 1000)) + 1000;
  await page
    .getByLabel("確認コード（6 桁）", { exact: true })
    .fill(await totpCodeForStep(secret, wrongStep));
  await page.getByRole("button", { name: "確認" }).click();
  await expect(page.getByText("確認コードが正しくありません")).toBeVisible();
  await page.getByRole("button", { name: "リカバリーコードを使う" }).click();
  await page.getByLabel("リカバリーコード").fill(recoveryCodes[1] as string);
  await page.getByRole("button", { name: "確認" }).click();
  await expect(page).toHaveURL(/\/requests$/);

  await page.getByRole("link", { name: "二要素認証" }).click();
  await page
    .getByLabel("確認コード（6 桁）またはリカバリーコード")
    .fill(recoveryCodes[2] as string);
  await page.getByRole("button", { name: "解除" }).click();
  await expect(
    page.getByRole("heading", { name: "1 認証アプリで読み取る" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("確認コード（6 桁）", { exact: true }),
  ).toHaveValue("");

  await page.getByRole("button", { name: "ログアウト" }).click();
  await page.getByLabel("メールアドレス").fill(owner.email);
  await page.getByLabel("パスワード").fill(owner.password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page).toHaveURL(/\/requests$/);
});
