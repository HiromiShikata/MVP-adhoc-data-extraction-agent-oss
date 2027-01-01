import { expect, type Page } from "@playwright/test";

export type E2eEnvironment = {
  baseUrl: string;
  superAdminEmail: string;
  superAdminPassword: string;
  fixtureOrigin: string;
};

export type OwnerAccount = { email: string; password: string };

export const readE2eEnvironment = (): E2eEnvironment => {
  const baseUrl = process.env.E2E_BASE_URL;
  const superAdminEmail = process.env.E2E_SUPERADMIN_EMAIL;
  const superAdminPassword = process.env.E2E_SUPERADMIN_PASSWORD;
  const fixtureOrigin = process.env.E2E_STORE_FIXTURE_ORIGIN;
  expect(baseUrl).toBeTruthy();
  expect(superAdminEmail).toBeTruthy();
  expect(superAdminPassword).toBeTruthy();
  expect(fixtureOrigin).toBeTruthy();
  return {
    baseUrl: baseUrl as string,
    superAdminEmail: superAdminEmail as string,
    superAdminPassword: superAdminPassword as string,
    fixtureOrigin: fixtureOrigin as string,
  };
};

// Waits for an API response whose URL matches the pattern. Transitions wait on
// the response they depend on, then assert the rendered result within the
// 3 second expect budget.
export const apiResponse = (page: Page, method: string, urlPattern: RegExp) =>
  page.waitForResponse(
    (response) =>
      response.request().method() === method && urlPattern.test(response.url()),
  );

const signIn = async (page: Page, email: string, password: string) => {
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByLabel("パスワード").fill(password);
  const loginResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/auth/login"),
  );
  await page.getByRole("button", { name: "ログイン" }).click();
  await loginResponse;
};

// Creates a tenant and an Owner through the SuperAdmin UI, accepts the
// invitation, and leaves the browser signed in as that Owner on /requests.
export const createTenantOwner = async (
  page: Page,
  env: E2eEnvironment,
): Promise<OwnerAccount> => {
  await page.goto(`${env.baseUrl}/login`);
  await signIn(page, env.superAdminEmail, env.superAdminPassword);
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
  const owner: OwnerAccount = {
    email: `owner-${crypto.randomUUID()}@example.invalid`,
    password: crypto.randomUUID(),
  };
  await page.getByLabel("メールアドレス").fill(owner.email);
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
  await page.getByLabel("パスワード", { exact: true }).fill(owner.password);
  await page
    .getByLabel("パスワード（確認）", { exact: true })
    .fill(owner.password);
  const ownerAccountResponse = apiResponse(
    page,
    "POST",
    /\/api\/invitations\/[^/]+\/accept$/,
  );
  const requestsResponse = apiResponse(page, "GET", /\/api\/questions(\?|$)/);
  await page.getByRole("button", { name: "アカウント作成" }).click();
  await ownerAccountResponse;
  await requestsResponse;
  await expect(page).toHaveURL(/\/requests/);
  return owner;
};

// Sidebar links carry a bullet glyph in their accessible name, so they are
// matched by their visible label, and the link must be visible within the
// 3 second expect budget before it is clicked.
export const openSidebarLink = async (page: Page, label: string) => {
  const link = page.getByRole("link", { name: label });
  await expect(link).toBeVisible();
  await link.click();
};

export const registerDataSource = async (
  page: Page,
  name: string,
  url: string,
) => {
  await openSidebarLink(page, "データ源");
  await page
    .getByRole("button", { name: "データ源を登録", exact: true })
    .click();
  await page.getByLabel("名前", { exact: true }).fill(name);
  await page.getByLabel("URL", { exact: true }).fill(url);
  const sourceResponse = apiResponse(page, "POST", /\/api\/sources$/);
  const sourceDetailResponse = apiResponse(
    page,
    "GET",
    /\/api\/sources\/[^/]+$/,
  );
  await page.getByRole("button", { name: "登録", exact: true }).click();
  await sourceResponse;
  await sourceDetailResponse;
  await expect(page).toHaveURL(/\/sources\/[^/]+$/);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
};

// Signs out through the header button and signs in again as the same Owner.
// Each cycle writes one auth.logout and one auth.login.success audit record.
export const signOutAndSignInAgain = async (
  page: Page,
  owner: OwnerAccount,
) => {
  const logoutResponse = apiResponse(page, "POST", /\/api\/auth\/logout$/);
  await page.getByRole("button", { name: "ログアウト", exact: true }).click();
  await logoutResponse;
  await expect(page).toHaveURL(/\/login/);
  const requestsResponse = apiResponse(page, "GET", /\/api\/questions(\?|$)/);
  await signIn(page, owner.email, owner.password);
  await requestsResponse;
  await expect(page).toHaveURL(/\/requests/);
};

export const toDateTimeLocalValue = (date: Date): string => {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
