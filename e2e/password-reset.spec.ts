import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { createOwnerAccount } from "./support/owner-account";

const screenshotDirectory = "test-results/screens";

// Full-page captures of the real app, at the two widths the PR description compares.
// Each capture ends with the 1280x900 viewport, so the steps after it run at the desktop width.
const captureScreen = async (page: Page, name: string) => {
  mkdirSync(screenshotDirectory, { recursive: true });
  for (const viewport of [
    { label: "sp", width: 375, height: 812 },
    { label: "pc", width: 1280, height: 900 },
  ]) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await page.screenshot({
      path: `${screenshotDirectory}/${name}-${viewport.label}.png`,
      fullPage: true,
    });
  }
};

test("AC-17: requests a reset through the UI and completes it from the received email link", async ({
  page,
  browser,
  request,
}) => {
  const baseUrl = process.env.E2E_BASE_URL;
  const inboxUrl = process.env.PASSWORD_RESET_MAIL_INBOX_URL;
  expect(baseUrl).toBeTruthy();
  expect(inboxUrl).toBeTruthy();

  const owner = await createOwnerAccount(page);
  const context = await browser.newContext();
  const resetPage = await context.newPage();
  const newPassword = crypto.randomUUID();

  await resetPage.goto(`${baseUrl}/login`);
  await expect(
    resetPage.getByRole("link", { name: "パスワードを忘れた方" }),
  ).toBeVisible();
  await captureScreen(resetPage, "login");
  await resetPage.getByRole("link", { name: "パスワードを忘れた方" }).click();
  await expect(resetPage).toHaveURL(/\/password\/reset$/);
  await captureScreen(resetPage, "password-reset");
  await resetPage.getByLabel("メールアドレス").fill(owner.email);
  await resetPage.getByRole("button", { name: "再設定メールを送る" }).click();
  await expect(
    resetPage.getByText("再設定のメールを送りました。", { exact: false }),
  ).toBeVisible();

  const inboxResponse = await request.get(inboxUrl as string);
  expect(inboxResponse.ok()).toBeTruthy();
  const inbox = (await inboxResponse.json()) as Array<{
    to: string[];
    textBody: string;
  }>;
  const mailText = inbox
    .filter((message) => message.to.includes(owner.email))
    .map((message) => message.textBody)
    .join("\n");
  const link = mailText.match(
    /https?:\/\/[^\s"<>]+\/password\/reset\/new\?token=[^\s"<>]+/,
  )?.[0];
  expect(link).toBeTruthy();
  await resetPage.goto(link as string);
  await expect(
    resetPage.getByLabel("新しいパスワード", { exact: true }),
  ).toBeVisible();
  await captureScreen(resetPage, "password-reset-new");
  await resetPage
    .getByLabel("新しいパスワード", { exact: true })
    .fill(newPassword);
  await resetPage
    .getByLabel("新しいパスワード（確認）", { exact: true })
    .fill(newPassword);
  await resetPage.getByRole("button", { name: "パスワードを設定" }).click();
  await expect(
    resetPage.getByText("パスワードを設定しました。", { exact: false }),
  ).toBeVisible();
  await resetPage.getByRole("link", { name: "ログインに戻る" }).click();
  await resetPage.getByLabel("メールアドレス").fill(owner.email);
  await resetPage.getByLabel("パスワード").fill(newPassword);
  await resetPage.getByRole("button", { name: "ログイン" }).click();
  await expect(resetPage).toHaveURL(/\/requests/);
  await context.close();
});
