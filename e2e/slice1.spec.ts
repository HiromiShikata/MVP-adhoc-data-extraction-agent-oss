import { expect, test } from "@playwright/test";
import { createOwnerWithImportedStore } from "./support/owner-with-store";

test("SuperAdmin to Owner data extraction journey", async ({ page }) => {
  const baseUrl = await createOwnerWithImportedStore(page);

  await page.getByRole("link", { name: "ロール" }).click();
  await page.getByRole("button", { name: "ロールを作成", exact: true }).click();
  await page.getByLabel("ロール名", { exact: true }).fill("CSV viewer");
  await page.getByLabel("依頼の作成と閲覧", { exact: true }).check();
  const roleResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/roles"),
  );
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await roleResponse;
  await page.getByRole("link", { name: "招待" }).click();
  await page.getByRole("button", { name: "招待を発行", exact: true }).click();
  const invitedEmail = `viewer-${crypto.randomUUID()}@example.invalid`;
  await page.getByLabel("メールアドレス", { exact: true }).fill(invitedEmail);
  await page.getByLabel("名前", { exact: true }).fill("CSV viewer");
  await page.getByLabel("CSV viewer", { exact: true }).check();
  const viewerInvitationResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/invitations"),
  );
  await page.getByRole("button", { name: "招待", exact: true }).click();
  await viewerInvitationResponse;
  const viewerInvitationUrl = await page
    .getByTestId("invitation-url")
    .textContent();
  expect(viewerInvitationUrl).toMatch(/\/invitations\//);
  const logoutResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/auth/logout"),
  );
  await page.getByRole("button", { name: "ログアウト", exact: true }).click();
  await logoutResponse;
  await page.goto(viewerInvitationUrl as string);
  const viewerPassword = crypto.randomUUID();
  await page.getByLabel("パスワード", { exact: true }).fill(viewerPassword);
  await page
    .getByLabel("パスワード（確認）", { exact: true })
    .fill(viewerPassword);
  const viewerAccountResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/invitations\/[^/]+\/accept$/.test(response.url()),
  );
  await page
    .getByRole("button", { name: "アカウント作成", exact: true })
    .click();
  await viewerAccountResponse;
  await page.goto(`${baseUrl}/settings/users`);
  await expect(
    page.getByRole("heading", { name: "権限がありません", exact: true }),
  ).toBeVisible();
  await page.goto(`${baseUrl}/admin/tenants`);
  await expect(
    page.getByRole("heading", { name: "権限がありません", exact: true }),
  ).toBeVisible();
});
