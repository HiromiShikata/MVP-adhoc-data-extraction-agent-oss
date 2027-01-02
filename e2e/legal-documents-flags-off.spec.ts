import { expect, test } from "@playwright/test";

test("legal document links and pages stay hidden when the effective date is empty", async ({
  page,
}) => {
  const effectiveDateResponse = page.waitForResponse((response) =>
    response.url().endsWith("/legal-documents/effective-date"),
  );
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "ログイン" })).toBeVisible();
  await effectiveDateResponse;
  await expect(page.getByRole("navigation", { name: "規約" })).toHaveCount(0);

  await page.goto("/legal/terms");
  await expect(
    page.getByText("このページは公開されていません。"),
  ).toBeVisible();
});
