import { expect, type Page } from "@playwright/test";

export const createOwnerWithImportedStore = async (
  page: Page,
): Promise<string> => {
  const baseUrl = process.env.E2E_BASE_URL;
  const email = process.env.E2E_SUPERADMIN_EMAIL;
  const password = process.env.E2E_SUPERADMIN_PASSWORD;
  const fixtureOrigin = process.env.E2E_STORE_FIXTURE_ORIGIN;
  expect(baseUrl).toBeTruthy();
  expect(email).toBeTruthy();
  expect(password).toBeTruthy();
  expect(fixtureOrigin).toBeTruthy();

  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("メールアドレス").fill(email as string);
  await page.getByLabel("パスワード").fill(password as string);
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
  await page
    .getByLabel("メールアドレス")
    .fill(`owner-${crypto.randomUUID()}@example.invalid`);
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
  const ownerPassword = crypto.randomUUID();
  await page.getByLabel("パスワード", { exact: true }).fill(ownerPassword);
  await page
    .getByLabel("パスワード（確認）", { exact: true })
    .fill(ownerPassword);
  const ownerAccountResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/invitations\/[^/]+\/accept$/.test(response.url()),
  );
  await page.getByRole("button", { name: "アカウント作成" }).click();
  await ownerAccountResponse;
  await expect(page).toHaveURL(/\/requests/);
  await page.getByRole("link", { name: "データ源" }).click();
  await page.getByRole("button", { name: "データ源を登録" }).click();
  await page.getByLabel("名前").fill("店舗ページ");
  await page
    .getByLabel("URL")
    .fill(
      [
        `${fixtureOrigin}/store-a.html`,
        `${fixtureOrigin}/store-b.html`,
        `${fixtureOrigin}/store-c.html`,
        `${fixtureOrigin}/store-d.html`,
      ].join("\n"),
    );
  await page.getByRole("button", { name: "登録" }).click();
  const importResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/imports"),
  );
  await page.getByRole("button", { name: "取り込み" }).click();
  await importResponse;
  await page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      /\/api\/sources\/[^/]+$/.test(response.url()),
  );
  await expect(page.getByRole("table")).toContainText("Fixture Store A");
  return baseUrl as string;
};
