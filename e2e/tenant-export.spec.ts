import { expect, test } from "@playwright/test";
import { createOwnerWithImportedStore } from "./support/owner-with-store";

test("tenant owner exports all tenant data as a ZIP file", async ({ page }) => {
  const baseUrl = await createOwnerWithImportedStore(page);

  await page.getByRole("link", { name: /データのエクスポート$/ }).click();
  await expect(
    page.getByRole("heading", { name: "データのエクスポート", exact: true }),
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
  const fileHref = await completedRow
    .first()
    .getByRole("link", { name: "取得", exact: true })
    .getAttribute("href");
  expect(fileHref).toMatch(/^\/api\/tenant-exports\/[^/]+\/file$/);
  const response = await page.request.get(
    new URL(fileHref as string, baseUrl).toString(),
  );
  expect(response.status()).toBe(200);
  expect((await response.body()).subarray(0, 4).toString("latin1")).toBe(
    "PK\u0003\u0004",
  );
});
