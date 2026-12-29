import { expect, test } from "@playwright/test";

test("AC-17: requests a reset through the UI and completes it from the received email link", async ({
  page,
  request,
}) => {
  const baseUrl = process.env.E2E_BASE_URL;
  const email = process.env.PASSWORD_RESET_E2E_EMAIL;
  const newPassword = process.env.PASSWORD_RESET_E2E_NEW_PASSWORD;
  const inboxUrl = process.env.PASSWORD_RESET_MAIL_INBOX_URL;
  expect(baseUrl).toBeTruthy();
  expect(email).toBeTruthy();
  expect(newPassword).toBeTruthy();
  expect(inboxUrl).toBeTruthy();

  await page.goto(`${baseUrl}/login`);
  await page.getByRole("link", { name: "パスワードを忘れた方" }).click();
  await expect(page).toHaveURL(/\/password\/reset$/);
  await page.getByLabel("メールアドレス").fill(email as string);
  await page.getByRole("button", { name: "再設定メールを送る" }).click();
  await expect(
    page.getByText("再設定のメールを送りました。", { exact: false }),
  ).toBeVisible();

  const inboxResponse = await request.get(inboxUrl as string);
  expect(inboxResponse.ok()).toBeTruthy();
  const inbox = (await inboxResponse.json()) as Array<{
    textBody?: string;
    body?: string;
    text?: string;
  }>;
  const mailText = inbox
    .map((message) => message.textBody ?? message.body ?? message.text ?? "")
    .join("\n");
  const link = mailText.match(
    /https?:\/\/[^\s"<>]+\/password\/reset\/new\?token=[^\s"<>]+/,
  )?.[0];
  expect(link).toBeTruthy();
  await page.goto(link as string);
  await page
    .getByLabel("新しいパスワード", { exact: true })
    .fill(newPassword as string);
  await page
    .getByLabel("新しいパスワード（確認）", { exact: true })
    .fill(newPassword as string);
  await page.getByRole("button", { name: "パスワードを設定" }).click();
  await expect(
    page.getByText("パスワードを設定しました。", { exact: false }),
  ).toBeVisible();
  await page.getByRole("link", { name: "ログインに戻る" }).click();
  await page.getByLabel("メールアドレス").fill(email as string);
  await page.getByLabel("パスワード").fill(newPassword as string);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page).toHaveURL(/\/requests|\/admin\/tenants/);
});
