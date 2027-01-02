import { expect, test } from "@playwright/test";

const screenshotDir = "test-results/legal-documents";
const viewports = [
  { name: "desktop", width: 1280, height: 900 },
  { name: "mobile", width: 375, height: 812 },
] as const;
const documents = [
  { label: "利用規約", path: "/legal/terms", title: "利用規約" },
  {
    label: "プライバシーポリシー",
    path: "/legal/privacy",
    title: "プライバシーポリシー",
  },
  {
    label: "特定商取引法に基づく表示",
    path: "/legal/commercial-transactions",
    title: "特定商取引法に基づく表示",
  },
] as const;

test("legal document links on login open the three pages without login", async ({
  page,
}) => {
  for (const viewport of viewports) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await page.goto("/login");
    const links = page.getByRole("navigation", { name: "規約" });
    for (const document of documents) {
      await expect(
        links.getByRole("link", { name: document.label, exact: true }),
      ).toHaveAttribute("href", document.path);
    }
    await page.screenshot({
      path: `${screenshotDir}/login-${viewport.name}.png`,
      fullPage: true,
    });
    for (const document of documents) {
      await page.goto(document.path);
      await expect(
        page.getByRole("heading", { level: 1, name: document.title }),
      ).toBeVisible();
      await expect(
        page.getByText("このページは公開されていません。"),
      ).toHaveCount(0);
      await page.screenshot({
        path: `${screenshotDir}/${document.path.slice("/legal/".length)}-${viewport.name}.png`,
        fullPage: true,
      });
    }
  }
});
