import { expect, test } from "@playwright/test";
import { createOwnerWithImportedStore } from "./support/owner-with-store";

test("SSO settings screen stays hidden while its flag is OFF", async ({
  page,
}) => {
  const baseUrl = await createOwnerWithImportedStore(page);

  await expect(page.getByRole("link", { name: "SSO の設定" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "テナント設定" })).toBeVisible();

  await page.goto(`${baseUrl}/settings/sso`);
  await expect(page).toHaveURL(/\/settings\/tenant$/);
  await expect(page.getByRole("link", { name: "テナント設定" })).toBeVisible();
});
