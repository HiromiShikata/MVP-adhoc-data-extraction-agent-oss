import { expect, type Page } from "@playwright/test";
import { createOwnerWithImportedStore } from "./owner-with-store";

// The AI-backed steps of the SuperAdmin question journey. The CI spec runs it
// against the fixed-answer AI; the real-AI spec runs it against a deployed
// environment. The steps are the same in both.
export const runAiQuestionJourney = async (page: Page): Promise<void> => {
  await createOwnerWithImportedStore(page);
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
};
