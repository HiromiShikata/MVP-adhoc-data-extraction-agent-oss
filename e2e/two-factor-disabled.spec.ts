import { expect, test } from "@playwright/test";

test("keeps two-factor authentication unavailable when the feature setting is off", async ({
  page,
}) => {
  const baseUrl = process.env.E2E_BASE_URL;
  const email = process.env.E2E_SUPERADMIN_EMAIL;
  const password = process.env.E2E_SUPERADMIN_PASSWORD;
  expect(baseUrl).toBeTruthy();
  expect(email).toBeTruthy();
  expect(password).toBeTruthy();

  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("メールアドレス").fill(email as string);
  await page.getByLabel("パスワード").fill(password as string);
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page).toHaveURL(/\/admin\/tenants$/);
  await expect(
    page.getByRole("link", { name: "二要素認証" }),
  ).not.toBeVisible();
  await expect(page.getByText("二要素認証")).not.toBeVisible();
  await expect(page.getByText("確認コード")).not.toBeVisible();

  await page.getByRole("link", { name: "テナント一覧" }).click();
  await expect(page.getByText("二要素認証")).not.toBeVisible();
  await expect(page.getByText("確認コード")).not.toBeVisible();

  for (const path of ["/settings/two-factor", "/login/two-factor"]) {
    await page.goto(`${baseUrl}${path}`);
    await expect(page).toHaveURL(/\/requests$/);
    await expect(page.getByText("二要素認証")).not.toBeVisible();
    await expect(page.getByText("確認コード")).not.toBeVisible();
  }
});
