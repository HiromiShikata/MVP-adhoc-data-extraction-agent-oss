import { describe, expect, it } from "vitest";
import { HttpImportPage } from "./HttpImportPage";

class RecordingStorage {
  readonly keys: string[] = [];
  async put(key: string): Promise<void> {
    this.keys.push(key);
  }
}

class RecordingResolver {
  readonly resolved: string[] = [];
  async resolve(hostname: string): Promise<string[]> {
    this.resolved.push(hostname);
    return ["100.64.1.1"];
  }
}

describe("HttpImportPage with the flag off", () => {
  it("fetches the URL once as given, stores it under the legacy key and never resolves the host", async () => {
    const requested: string[] = [];
    const storage = new RecordingStorage();
    const resolver = new RecordingResolver();
    const adapter = new HttpImportPage(
      async (url) => {
        requested.push(url);
        return new Response("<html>page</html>", { status: 200 });
      },
      storage as never,
      resolver as never,
    );
    const html = await adapter.fetchPage(
      "https://www.example.com/store/",
      "tenant-1",
    );
    expect(html).toBe("<html>page</html>");
    expect(requested).toEqual(["https://www.example.com/store/"]);
    expect(storage.keys).toEqual([
      `pages/${encodeURIComponent("https://www.example.com/store/")}`,
    ]);
    expect(resolver.resolved).toEqual([]);
  });

  it("throws the status of a failed page as before", async () => {
    const adapter = new HttpImportPage(
      async () => new Response("", { status: 503 }),
    );
    await expect(
      adapter.fetchPage("https://www.example.com/store/", "tenant-1"),
    ).rejects.toThrow("Import page returned 503");
  });
});
