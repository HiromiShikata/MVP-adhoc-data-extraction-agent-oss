import { expect, test } from "@playwright/test";

const exportFlag = process.env.E2E_TENANT_EXPORT_ENABLED;

test("export is available when the flag is on", async ({ page }) => {
  test.skip(exportFlag !== "true", "E2E_TENANT_EXPORT_ENABLED is not true");
  const baseUrl = process.env.E2E_BASE_URL;
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  expect(baseUrl).toBeTruthy();
  expect(email).toBeTruthy();
  expect(password).toBeTruthy();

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
  await expect(page).toHaveURL(/\/requests/);

  await page.getByRole("link", { name: /データのエクスポート$/ }).click();
  await expect(
    page.getByRole("heading", { name: /データのエクスポート$/ }),
  ).toBeVisible();
  const createResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/tenant-exports"),
  );
  await page
    .getByRole("button", { name: "エクスポートを作成", exact: true })
    .click();
  expect((await createResponse).status()).toBe(201);
  const completedRow = page.getByRole("row").filter({ hasText: "完了" });
  await expect(completedRow.first()).toBeVisible();
  const fileLink = completedRow
    .first()
    .getByRole("link", { name: "取得", exact: true });
  const fileHref = await fileLink.getAttribute("href");
  expect(fileHref).toMatch(/^\/api\/tenant-exports\/[^/]+\/file$/);
  const response = await page.request.get(
    new URL(fileHref as string, baseUrl).toString(),
  );
  expect(response.status()).toBe(200);
  expect((await response.body()).subarray(0, 4).toString("latin1")).toBe(
    "PK\u0003\u0004",
  );
});

test("export is not available when the flag is off", async ({ page }) => {
  test.skip(exportFlag !== "false", "E2E_TENANT_EXPORT_ENABLED is not false");
  const baseUrl = process.env.E2E_BASE_URL;
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  expect(baseUrl).toBeTruthy();
  expect(email).toBeTruthy();
  expect(password).toBeTruthy();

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
  await expect(page).toHaveURL(/\/requests/);

  await expect(
    page.getByRole("link", { name: /データのエクスポート$/ }),
  ).toHaveCount(0);

  const listResponse = await page.request.get(
    new URL("/api/tenant-exports", baseUrl).toString(),
  );
  expect(listResponse.status()).toBe(404);
  const createResponse = await page.request.post(
    new URL("/api/tenant-exports", baseUrl).toString(),
  );
  expect(createResponse.status()).toBe(404);
});

test("tenant export flag must be true or false", async () => {
  expect(
    ["true", "false"],
    `E2E_TENANT_EXPORT_ENABLED must be "true" or "false", received ${exportFlag ?? "<unset>"}`,
  ).toContain(exportFlag);
});
