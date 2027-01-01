import { expect, test } from "@playwright/test";
import { createOwnerWithImportedStore } from "./support/owner-with-store";

// Runs in the flags-on stack, where DATA_SOURCE_GENERALIZATION_ENABLED is ON.
// A source URL that names an internal address is refused at registration.
test("Owner's source registration refuses an internal address", async ({
  page,
}) => {
  await createOwnerWithImportedStore(page);
  await page.getByRole("button", { name: "データ源を登録" }).click();
  await page.getByLabel("名前").fill("内部の取り込み先");
  await page.getByLabel("URL").fill("https://127.0.0.1/store-a.html");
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
