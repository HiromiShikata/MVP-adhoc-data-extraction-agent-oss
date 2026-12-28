import { expect, test } from "@playwright/test";

test("SuperAdmin to Owner data extraction journey", async ({ page }) => {
  const baseUrl = process.env.E2E_BASE_URL;
  const email = process.env.E2E_SUPERADMIN_EMAIL;
  const password = process.env.E2E_SUPERADMIN_PASSWORD;
  const fixtureOrigin = process.env.E2E_STORE_FIXTURE_ORIGIN;
  expect(baseUrl).toBeTruthy();
  expect(email).toBeTruthy();
  expect(password).toBeTruthy();
  expect(fixtureOrigin).toBeTruthy();

  await page.goto(`${baseUrl}/login`);
  await page.getByLabel("メールアドレス").fill(email as string);
  await page.getByLabel("パスワード").fill(password as string);
  const loginResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/auth/login"),
  );
  await page.getByRole("button", { name: "ログイン" }).click();
  await loginResponse;
  await expect(page).toHaveURL(/\/admin\/tenants/);

  const tenantName = `E2E ${crypto.randomUUID()}`;
  await page.getByRole("button", { name: "テナントを作成" }).click();
  await page.getByLabel("テナント名").fill(tenantName);
  const tenantResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/admin/tenants"),
  );
  await page.getByRole("button", { name: "作成", exact: true }).click();
  await tenantResponse;
  await page.getByRole("link", { name: tenantName }).click();
  await page
    .getByRole("button", { name: "テナントに入る", exact: true })
    .click();
  await page.getByRole("button", { name: "Owner招待" }).click();
  await page
    .getByLabel("メールアドレス")
    .fill(`owner-${crypto.randomUUID()}@example.invalid`);
  await page.getByLabel("名前").fill(`Owner ${crypto.randomUUID()}`);
  const ownerInvitationResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/admin/tenants/") &&
      response.url().endsWith("/owners"),
  );
  await page.getByRole("button", { name: "招待" }).click();
  await ownerInvitationResponse;
  const invitationUrl = await page.getByTestId("invitation-url").textContent();
  expect(invitationUrl).toMatch(/\/invitations\//);

  await page.goto(invitationUrl as string);
  const ownerPassword = crypto.randomUUID();
  await page.getByLabel("パスワード", { exact: true }).fill(ownerPassword);
  await page
    .getByLabel("パスワード（確認）", { exact: true })
    .fill(ownerPassword);
  const ownerAccountResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      /\/api\/invitations\/[^/]+\/accept$/.test(response.url()),
  );
  await page.getByRole("button", { name: "アカウント作成" }).click();
  await ownerAccountResponse;
  await expect(page).toHaveURL(/\/requests/);
  await page.getByRole("link", { name: "データ源" }).click();
  await page.getByRole("button", { name: "データ源を登録" }).click();
  await page.getByLabel("名前").fill("店舗ページ");
  await page
    .getByLabel("URL")
    .fill(
      [
        `${fixtureOrigin}/store-a.html`,
        `${fixtureOrigin}/store-b.html`,
        `${fixtureOrigin}/store-c.html`,
        `${fixtureOrigin}/store-d.html`,
      ].join("\n"),
    );
  await page.getByRole("button", { name: "登録" }).click();
  const importResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/imports"),
  );
  await page.getByRole("button", { name: "取り込み" }).click();
  await importResponse;
  await page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      /\/api\/sources\/[^/]+$/.test(response.url()),
  );
  await expect(page.getByRole("table")).toContainText("Fixture Store A");
  await page.getByRole("link", { name: "新規依頼" }).click();
  await page.getByLabel("依頼内容").fill("店舗名と住所の一覧を出してください");
  const firstQuestionResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/questions"),
  );
  await page.getByRole("button", { name: "依頼" }).click();
  await firstQuestionResponse;
  await page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      /\/api\/questions\/[^/]+$/.test(response.url()),
  );
  await expect(page.getByRole("table")).toContainText("Fixture Store A");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSVダウンロード" }).click();
  const download = await downloadPromise;
  const stream = await download.createReadStream();
  expect(stream).not.toBeNull();
  let csv = "";
  for await (const chunk of stream ?? []) csv += chunk.toString();
  expect(csv).toContain("store_name");
  expect(csv).toContain("Fixture Store A");
  await page.getByRole("link", { name: "新規依頼" }).click();
  await page.getByLabel("依頼内容").fill("店舗ごとの今月の会員数");
  const secondQuestionResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().endsWith("/api/questions"),
  );
  await page.getByRole("button", { name: "依頼" }).click();
  await secondQuestionResponse;
  await page.getByRole("link", { name: "整備の依頼" }).click();
  await expect(page.getByRole("main")).toContainText("店舗ごとの今月の会員数");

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
