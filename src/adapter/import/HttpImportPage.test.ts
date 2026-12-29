import { describe, expect, it, vi } from "vitest";
import { HttpImportPage } from "./HttpImportPage";

describe("HTTP import page adapter", () => {
  it("passes a non-scheme URL through unchanged and stores under the tenant key", async () => {
    const fetcher = vi.fn(
      async () => new Response("<html>store</html>", { status: 200 }),
    );
    let storedKey = "";
    const storage = {
      put: async (key: string) => {
        storedKey = key;
      },
    };
    const adapter = new HttpImportPage(fetcher, storage);

    await adapter.fetchPage("example.com/no-scheme", "tenant-a");

    expect(fetcher).toHaveBeenCalledWith("example.com/no-scheme");
    expect(storedKey).toMatch(/^tenants\/tenant-a\/pages\//);
  });

  it("fetches and stores when called with the use case port order", async () => {
    const fetcher = vi.fn(
      async () => new Response("<html>store</html>", { status: 200 }),
    );
    let storedKey = "";
    const storage = {
      put: async (key: string) => {
        storedKey = key;
      },
    };
    const adapter = new HttpImportPage(fetcher, storage);

    await adapter.fetchPage("https://example.com/store", "tenant-a");

    expect(fetcher).toHaveBeenCalledWith("https://example.com/store");
    expect(storedKey).toMatch(/^tenants\/tenant-a\/pages\//);
  });

  it("fetches the registered URL and returns the HTML body", async () => {
    const fetcher = vi.fn(
      async () => new Response("<html>store</html>", { status: 200 }),
    );
    const adapter = new HttpImportPage(fetcher);

    await expect(
      adapter.fetchPage("https://www.example-brand.test/store/", "tenant-a"),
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
      adapter.fetchPage("https://www.example-brand.test/store/", "tenant-a"),
    ).rejects.toThrow();
  });
});
