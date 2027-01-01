import { expect, test } from "@playwright/test";
import {
  apiResponse,
  createTenantOwner,
  openSidebarLink,
  readE2eEnvironment,
  registerDataSource,
} from "./fixtures/permissionAuditScreens";

// Runs against a build made with VITE_PERMISSION_AUDIT_SCREENS_ENABLED unset.
// The audit log menu entry and the data source scope select must not appear.
test("Owner role golden path with the flag off hides the audit log and scope UI", async ({
  page,
}, testInfo) => {
  const env = readE2eEnvironment();
  await createTenantOwner(page, env);
  await registerDataSource(
    page,
    "店舗ページ",
    `${env.fixtureOrigin}/store-a.html`,
  );

  await expect(page.getByRole("link", { name: "テナント設定" })).toBeVisible();
  await expect(page.getByRole("link", { name: "監査ログ" })).toHaveCount(0);

  await openSidebarLink(page, "ロール");
  await page.getByRole("button", { name: "ロールを作成", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/roles\/new$/);
  const roleName = "Scoped viewer";
  await page.getByLabel("ロール名", { exact: true }).fill(roleName);
  await page.getByLabel("依頼の作成と閲覧", { exact: true }).check();
  await expect(page.locator("select")).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("role-form-flag-off.png"),
    fullPage: true,
  });
  const roleResponse = apiResponse(page, "POST", /\/api\/roles$/);
  const roleListResponse = apiResponse(page, "GET", /\/api\/roles$/);
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await roleResponse;
  await roleListResponse;
  await expect(page).toHaveURL(/\/settings\/roles$/);
  await expect(page.getByText(roleName, { exact: true })).toBeVisible();
});
