import { describe, expect, it } from "vitest";
import type { HostResolverPort } from "../../domain/usecase/adapter-interface/network/HostResolverPort";
import { HttpImportPage } from "./HttpImportPage";

class ScriptedHostResolver implements HostResolverPort {
  private readonly calls = new Map<string, number>();

  constructor(private readonly answers: Record<string, string[][]>) {}

  async resolve(hostname: string): Promise<string[]> {
    const callNumber = this.calls.get(hostname) ?? 0;
    this.calls.set(hostname, callNumber + 1);
    const answer = this.answers[hostname]?.[callNumber];
    if (answer === undefined)
      throw new Error(`missing DNS answer for ${hostname}`);
    return answer;
  }
}

describe("HttpImportPage resolution check before each request", () => {
  it("never requests a redirect hop whose later resolution is internal", async () => {
    const resolver = new ScriptedHostResolver({
      "public.example.com": [["8.8.8.8"], ["100.64.1.1"]],
    });
    const requested: string[] = [];
    const fetcher = async (url: string) => {
      requested.push(url);
      return new Response(null, {
        status: 302,
        headers: { location: "https://public.example.com/next" },
      });
    };
    const adapter = new HttpImportPage(fetcher, undefined, resolver, true);

    await expect(
      adapter.fetchPage("https://public.example.com/start", "tenant-1"),
    ).rejects.toThrow("source host rejected: internal_address");
    expect(requested).toEqual(["https://public.example.com/start"]);
  });

  it("does not invoke the fetcher when the only resolution is internal", async () => {
    const resolver = new ScriptedHostResolver({
      "public.example.com": [["100.64.1.1"]],
    });
    let fetchCount = 0;
    const fetcher = async (_url: string) => {
      fetchCount += 1;
      return new Response("unexpected", { status: 200 });
    };
    const adapter = new HttpImportPage(fetcher, undefined, resolver, true);

    await expect(
      adapter.fetchPage("https://public.example.com/start", "tenant-1"),
    ).rejects.toThrow();
    expect(fetchCount).toBe(0);
  });
});
