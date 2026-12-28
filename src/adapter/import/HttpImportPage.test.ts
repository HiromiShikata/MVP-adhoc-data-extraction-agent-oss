import { describe, expect, it, vi } from "vitest";
import { HttpImportPage } from "./HttpImportPage";

describe("HTTP import page adapter", () => {
  it("fetches the registered URL and returns the HTML body", async () => {
    const fetcher = vi.fn(
      async () => new Response("<html>store</html>", { status: 200 }),
    );
    const adapter = new HttpImportPage(fetcher);

    await expect(
      adapter.fetchPage("https://www.example-brand.test/store/"),
    ).resolves.toBe("<html>store</html>");
    expect(fetcher).toHaveBeenCalledWith(
      "https://www.example-brand.test/store/",
    );
  });

  it("rejects non-success responses", async () => {
    const adapter = new HttpImportPage(
      async () => new Response("blocked", { status: 503 }),
    );

    await expect(
      adapter.fetchPage("https://www.example-brand.test/store/"),
    ).rejects.toThrow();
  });
});
