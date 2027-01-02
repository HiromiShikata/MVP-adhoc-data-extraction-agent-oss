import { expect, type Page } from "@playwright/test";

export const createTwoFactorOwner = async (
  page: Page,
): Promise<{ email: string; password: string }> => {
  const baseUrl = process.env.E2E_BASE_URL;
  const superAdminEmail = process.env.E2E_SUPERADMIN_EMAIL;
  const superAdminPassword = process.env.E2E_SUPERADMIN_PASSWORD;
  expect(baseUrl).toBeTruthy();
  expect(superAdminEmail).toBeTruthy();
  expect(superAdminPassword).toBeTruthy();

  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("メールアドレス").fill(superAdminEmail as string);
  await page.getByLabel("パスワード").fill(superAdminPassword as string);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page).toHaveURL(/\/admin\/tenants/);

  const tenantName = `E2E ${crypto.randomUUID()}`;
  await page.getByRole("button", { name: "テナントを作成" }).click();
  await page.getByLabel("テナント名").fill(tenantName);
  await page.getByRole("button", { name: "作成", exact: true }).click();
  await page.getByRole("link", { name: tenantName }).click();
  await page
    .getByRole("button", { name: "テナントに入る", exact: true })
    .click();
  await page.getByRole("button", { name: "Owner招待" }).click();

  const email = `owner-${crypto.randomUUID()}@example.invalid`;
  const password = crypto.randomUUID();
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("名前").fill(`Owner ${crypto.randomUUID()}`);
  await page.getByRole("button", { name: "招待" }).click();
  const invitationUrl = await page.getByTestId("invitation-url").textContent();
  expect(invitationUrl).toMatch(/\/invitations\//);

  await page.goto(invitationUrl as string);
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page.getByLabel("パスワード（確認）", { exact: true }).fill(password);
  await page.getByRole("button", { name: "アカウント作成" }).click();
  await expect(page).toHaveURL(/\/requests/);
  return { email, password };
};
