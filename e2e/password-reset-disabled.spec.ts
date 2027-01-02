import { expect, test } from "@playwright/test";

test("AC-18: hides the password reset entry and routes when the setting is OFF", async ({
  page,
  request,
}) => {
  const baseUrl = process.env.E2E_BASE_URL;
  expect(baseUrl).toBeTruthy();

  await page.goto(`${baseUrl}/login`);
  await expect(page.getByRole("button", { name: "ログイン" })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "パスワードを忘れた方" }),
  ).toHaveCount(0);

  const config = await request.get(`${baseUrl}/api/config`);
  expect(await config.json()).toEqual({ passwordResetEnabled: false });

  const response = await request.post(`${baseUrl}/api/password-resets`, {
    data: { email: "member@example.test" },
  });
  expect(response.status()).toBe(404);
});
