import { expect, test } from "@playwright/test";
import { createOwnerWithImportedStore } from "./support/owner-with-store";

test("owner registers the tenant SSO provider on the SSO settings screen", async ({
  page,
}) => {
  const baseUrl = await createOwnerWithImportedStore(page);

  await page.getByRole("link", { name: "SSO の設定" }).click();
  await expect(page).toHaveURL(/\/settings\/sso$/);
  await expect(page.getByRole("heading", { name: "SSO の設定" })).toBeVisible();
  await expect(page.getByLabel("SSO ログイン URL")).toHaveValue(
    /\/api\/sso\/[^/]+\/start$/,
  );
  await expect(page.getByLabel("コールバック URL")).toHaveValue(
    `${baseUrl}/api/sso/callback`,
  );
  await expect(page.getByText("保存済み")).toHaveCount(0);

  await page.goto(`${baseUrl}/settings/tenant`);
  await expect(page).toHaveURL(/\/settings\/sso$/);

  await page.getByLabel("Issuer").fill("https://idp.example.invalid");
  await page.getByLabel("クライアント ID").fill("e2e-client-id");
  await page.getByLabel("クライアントシークレット").fill("e2e-client-secret");
  const saveResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url().endsWith("/api/tenant/sso"),
  );
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await saveResponse;

  await page.reload();
  await expect(page.getByText("保存済み")).toBeVisible();
  await expect(page.getByLabel("Issuer")).toHaveValue(
    "https://idp.example.invalid",
  );
  await expect(page.getByLabel("クライアントシークレット")).toHaveValue("");
  await expect(page.getByLabel("クライアントシークレット")).toHaveAttribute(
    "placeholder",
    /●+/,
  );

  await page.getByLabel("Issuer").fill("https://idp2.example.invalid");
  const keepSecretResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      response.url().endsWith("/api/tenant/sso"),
  );
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await keepSecretResponse;

  await page.reload();
  await expect(page.getByText("保存済み")).toBeVisible();
  await expect(page.getByLabel("Issuer")).toHaveValue(
    "https://idp2.example.invalid",
  );
});
