import { expect, test } from "@playwright/test";
import { createOwnerWithImportedStore } from "./support/owner-with-store";

test("tenant owner sees no data export link when the export is off", async ({
  page,
}) => {
  await createOwnerWithImportedStore(page);

  await expect(
    page.getByRole("link", { name: /データのエクスポート$/ }),
  ).toHaveCount(0);
});
