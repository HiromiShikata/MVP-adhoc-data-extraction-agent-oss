import { expect, type Page } from "@playwright/test";

export type OwnerAccount = { email: string; password: string };

export const createOwnerAccount = async (page: Page): Promise<OwnerAccount> => {
  const baseUrl = process.env.E2E_BASE_URL;
  const superAdminEmail = process.env.E2E_SUPERADMIN_EMAIL;
  const superAdminPassword = process.env.E2E_SUPERADMIN_PASSWORD;
  expect(baseUrl).toBeTruthy();
  expect(superAdminEmail).toBeTruthy();
  expect(superAdminPassword).toBeTruthy();

  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("メールアドレス").fill(superAdminEmail as string);
  await page.getByLabel("パスワード").fill(superAdminPassword as string);
  const loginResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/auth/login"),
  );
  await page.getByRole("button", { name: "ログイン" }).click();
  await loginResponse;
  await expect(page).toHaveURL(/\/admin\/tenants/);

  const tenantName = `E2E ${crypto.randomUUID()}`;
  await page.getByRole("button", { name: "テナントを作成" }).click();
  await page.getByLabel("テナント名").fill(tenantName);
  const tenantResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/admin/tenants"),
  );
  await page.getByRole("button", { name: "作成", exact: true }).click();
  await tenantResponse;
  await page.getByRole("link", { name: tenantName }).click();
  await page
    .getByRole("button", { name: "テナントに入る", exact: true })
    .click();
  await page.getByRole("button", { name: "Owner招待" }).click();
  const email = `owner-${crypto.randomUUID()}@example.invalid`;
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("名前").fill(`Owner ${crypto.randomUUID()}`);
  const ownerInvitationResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/admin/tenants/") &&
      response.url().endsWith("/owners"),
  );
  await page.getByRole("button", { name: "招待" }).click();
  await ownerInvitationResponse;
  const invitationUrl = await page.getByTestId("invitation-url").textContent();
  expect(invitationUrl).toMatch(/\/invitations\//);

  await page.goto(invitationUrl as string);
  const password = crypto.randomUUID();
  await page.getByLabel("パスワード", { exact: true }).fill(password);
  await page.getByLabel("パスワード（確認）", { exact: true }).fill(password);
  const accountResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/invitations\/[^/]+\/accept$/.test(response.url()),
  );
  await page.getByRole("button", { name: "アカウント作成" }).click();
  await accountResponse;
  await expect(page).toHaveURL(/\/requests/);
  return { email, password };
};
