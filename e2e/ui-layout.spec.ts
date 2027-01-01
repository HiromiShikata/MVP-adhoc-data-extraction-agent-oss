import { expect, type Page, test } from "@playwright/test";

const storybookUrl = process.env.STORYBOOK_URL;

test.describe("Storybook responsive UI", () => {
  test.skip(
    !storybookUrl,
    "STORYBOOK_URL is required to run the static Storybook UI checks",
  );

  const openStory = async (
    page: Page,
    storyId: string,
    viewport: { width: number; height: number },
  ) => {
    await page.setViewportSize(viewport);
    await page.goto(
      `${storybookUrl}/iframe.html?id=${storyId}&viewManual=true`,
    );
  };

  const expectMobileHeaderConstraints = async (page: Page) => {
    const header = page.locator("header.topbar");
    expect(
      await header.evaluate((element) => element.scrollHeight),
    ).toBeLessThanOrEqual(56);
    await expect
      .poll(() =>
        page
          .locator("header.topbar")
          .evaluate((element) => element.getBoundingClientRect().height),
      )
      .toBeCloseTo(56, 0);
    for (const selector of [".brand", ".tenant-title"]) {
      const lineCountHeight = await page
        .locator(selector)
        .evaluate((element) => {
          const style = getComputedStyle(element);
          const lineHeight = Number.parseFloat(style.lineHeight);
          return {
            height: element.getBoundingClientRect().height,
            maxHeight: lineHeight * 1.5 + 1,
          };
        });
      expect(lineCountHeight.height).toBeLessThanOrEqual(
        lineCountHeight.maxHeight,
      );
    }
    await expect(page.locator(".tenant-title")).toHaveCSS(
      "text-overflow",
      "ellipsis",
    );
    await expect(page.locator(".tenant-title")).toHaveCSS("overflow", "hidden");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
  };

  test("keeps the tenant layout within the mobile header", async ({ page }) => {
    await openStory(page, "shared-layout--tenant", { width: 390, height: 844 });
    await expectMobileHeaderConstraints(page);
  });

  test("truncates long tenant and role names without growing the mobile header", async ({
    page,
  }) => {
    await openStory(page, "shared-layout--long-names", {
      width: 390,
      height: 844,
    });
    await expectMobileHeaderConstraints(page);
    const brandState = await page.locator(".brand").evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        text: element.textContent?.trim(),
        textOverflow: style.textOverflow,
        overflow: style.overflow,
      };
    });
    expect(brandState.scrollWidth).toBeLessThanOrEqual(brandState.clientWidth);
    expect(brandState.text).toBe("データ抽出");
    expect(
      brandState.textOverflow === "ellipsis" &&
        brandState.overflow === "hidden",
    ).toBe(false);
  });

  test("preserves the desktop header geometry", async ({ page }) => {
    await openStory(page, "shared-layout--tenant", {
      width: 1440,
      height: 900,
    });
    const header = page.locator("header.topbar");
    const box = await header.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.height).toBeCloseTo(56, 0);
    expect(box?.x).toBe(240);
    expect(box?.width).toBe(1200);
    await expect(page.locator(".tenant-title")).not.toHaveCSS(
      "white-space",
      "nowrap",
    );
    await expect(page.locator(".tenant-title")).not.toHaveCSS(
      "text-overflow",
      "ellipsis",
    );
  });

  test("renders each support request field on its own line", async ({
    page,
  }) => {
    await openStory(page, "spot-support-supportrequestlist--default", {
      width: 390,
      height: 844,
    });
    const items = page.locator(".support-item");
    await expect(items).not.toHaveCount(0);
    for (const item of await items.all()) {
      const positions = await item.evaluate((element) => {
        const getBottom = (selector: string) =>
          element.querySelector(selector)?.getBoundingClientRect().bottom ?? 0;
        const getTop = (selector: string) =>
          element.querySelector(selector)?.getBoundingClientRect().top ?? 0;
        return {
          textBottom: getBottom(".support-item-text"),
          reasonTop: getTop(".support-item-reason"),
          reasonBottom: getBottom(".support-item-reason"),
          timeTop: getTop(".support-item-time"),
        };
      });
      expect(positions.textBottom).toBeLessThanOrEqual(positions.reasonTop + 1);
      expect(positions.reasonBottom).toBeLessThanOrEqual(positions.timeTop + 1);
    }
  });
});
