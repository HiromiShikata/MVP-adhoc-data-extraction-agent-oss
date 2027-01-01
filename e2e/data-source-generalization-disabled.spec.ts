import { expect, test } from "@playwright/test";
import { createOwnerWithImportedStore } from "./support/owner-with-store";

// Runs in the flags-off stack, where DATA_SOURCE_GENERALIZATION_ENABLED is at
// its default OFF. The host must be listed in ALLOWED_IMPORT_HOSTS, so a public
// host outside that list is refused as before.
test("Owner's source registration refuses a host outside the allowed list while OFF", async ({
  page,
}) => {
  await createOwnerWithImportedStore(page);
  await page.getByRole("button", { name: "データ源を登録" }).click();
  await page.getByLabel("名前").fill("許可されていない取り込み先");
  await page.getByLabel("URL").fill("https://example.org/store-a.html");
  const registrationResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/sources"),
  );
  await page.getByRole("button", { name: "登録" }).click();
  const response = await registrationResponse;
  expect(response.status()).toBe(400);
  expect(await response.json()).toEqual({
    error: {
      code: "INVALID_SOURCE_URL",
      message: "Source URL is not accepted",
    },
  });
});
