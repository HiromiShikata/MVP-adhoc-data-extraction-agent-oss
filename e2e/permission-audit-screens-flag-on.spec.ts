import { expect, test } from "@playwright/test";
import {
  apiResponse,
  createTenantOwner,
  openSidebarLink,
  readE2eEnvironment,
  registerDataSource,
  signOutAndSignInAgain,
  toDateTimeLocalValue,
} from "./fixtures/permissionAuditScreens";

// Runs against a build made with VITE_PERMISSION_AUDIT_SCREENS_ENABLED=true.
// Each login cycle adds two audit records, so the unfiltered audit log holds
// more than one page (50 records) for the paging step.
const loginCycleCount = 26;
const oneDayMilliseconds = 24 * 60 * 60 * 1000;

test("Owner audit log and scoped role golden path with the flag on", async ({
  page,
}, testInfo) => {
  const env = readE2eEnvironment();
  const owner = await createTenantOwner(page, env);
  await registerDataSource(
    page,
    "店舗ページ",
    `${env.fixtureOrigin}/store-a.html`,
  );

  await openSidebarLink(page, "ロール");
  const sourcesResponse = apiResponse(page, "GET", /\/api\/sources$/);
  await page.getByRole("button", { name: "ロールを作成", exact: true }).click();
  await sourcesResponse;
  await expect(page).toHaveURL(/\/settings\/roles\/new$/);
  const roleName = "Scoped viewer";
  await page.getByLabel("ロール名", { exact: true }).fill(roleName);
  await page.getByLabel("依頼の作成と閲覧", { exact: true }).check();
  await page
    .getByLabel("依頼の作成と閲覧の範囲", { exact: true })
    .selectOption({ label: "店舗ページ" });
  await page.getByLabel("依頼結果の閲覧", { exact: true }).check();
  await expect(
    page.getByLabel("依頼結果の閲覧の範囲", { exact: true }),
  ).toHaveValue("all");
  await page.screenshot({
    path: testInfo.outputPath("role-form-flag-on.png"),
    fullPage: true,
  });
  const roleResponse = apiResponse(page, "POST", /\/api\/roles$/);
  const roleListResponse = apiResponse(page, "GET", /\/api\/roles$/);
  await page.getByRole("button", { name: "作成", exact: true }).click();
  await roleResponse;
  await roleListResponse;
  await expect(page).toHaveURL(/\/settings\/roles$/);
  await expect(page.getByText(roleName, { exact: true })).toBeVisible();

  for (let cycle = 0; cycle < loginCycleCount; cycle += 1) {
    await signOutAndSignInAgain(page, owner);
  }

  const auditPageResponse = apiResponse(page, "GET", /\/api\/audit-logs/);
  await openSidebarLink(page, "監査ログ");
  await auditPageResponse;
  await expect(
    page.getByRole("heading", { name: "監査ログ", exact: true }),
  ).toBeVisible();
  const now = Date.now();
  await page
    .getByLabel("開始", { exact: true })
    .fill(toDateTimeLocalValue(new Date(now - oneDayMilliseconds)));
  await page
    .getByLabel("終了", { exact: true })
    .fill(toDateTimeLocalValue(new Date(now + oneDayMilliseconds)));
  await page.getByLabel("操作", { exact: true }).selectOption("role.create");
  const filteredResponse = apiResponse(page, "GET", /\/api\/audit-logs/);
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await filteredResponse;
  await expect(page.getByRole("table")).toContainText("role.create");
  await expect(page.locator(".audit-pager")).toContainText("全 1 件");
  await page.screenshot({
    path: testInfo.outputPath("audit-logs-flag-on.png"),
    fullPage: true,
  });

  await page.getByLabel("操作", { exact: true }).selectOption("");
  const unfilteredResponse = apiResponse(page, "GET", /\/api\/audit-logs/);
  await page.getByRole("button", { name: "検索", exact: true }).click();
  await unfilteredResponse;
  await expect(page.locator(".audit-pager")).toContainText(
    /1–50 件 \/ 全 (5[1-9]|[6-9]\d|\d{3,}) 件/,
  );
  const nextResponse = apiResponse(page, "GET", /\/api\/audit-logs/);
  await page.getByRole("button", { name: "次へ", exact: true }).click();
  await nextResponse;
  await expect(page.locator(".audit-pager")).toContainText("51–");
});
