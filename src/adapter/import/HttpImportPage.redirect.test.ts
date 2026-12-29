import { afterEach, describe, expect, it, vi } from "vitest";
import type { HostResolverPort } from "../../domain/usecase/adapter-interface/network/HostResolverPort";
import { HttpImportPage, tenantPageKey } from "./HttpImportPage";

const redirect = (location: string): Response =>
  new Response(null, { status: 302, headers: { location } });
const page = (body: string): Response => new Response(body, { status: 200 });

const scriptedFetcher = (responses: Record<string, Response>) => {
  const requested: string[] = [];
  const fetcher = async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    const response = responses[url];
    if (response === undefined) throw new Error(`unexpected request ${url}`);
    return response;
  };
  return { fetcher, requested };
};

class InMemoryPageStorage {
  readonly objects = new Map<string, string>();
  async put(key: string, value: string) {
    this.objects.set(key, value);
  }
}

const tenantId = "tenant-1";
const start = "https://www.example.com/start";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("tenantPageKey", () => {
  it("returns the tenant-scoped R2 key with the URL encoded", () => {
    const cases = [
      "https://www.example.com/a",
      "https://www.example-brand.test/store-a/?x=1&y=two",
    ];
    for (const url of cases) {
      expect(tenantPageKey(tenantId, url)).toBe(
        `tenants/${tenantId}/pages/${encodeURIComponent(url)}`,
      );
    }
  });
});

describe("HttpImportPage redirects", () => {
  it("follows a redirect to a public https URL, returns the final page and stores it under the final URL", async () => {
    const final = "https://www.example.com/final";
    const { fetcher, requested } = scriptedFetcher({
      [start]: redirect(final),
      [final]: page("<html>final</html>"),
    });
    const storage = new InMemoryPageStorage();
    const adapter = new HttpImportPage(
      fetcher as typeof fetch,
      storage,
      undefined,
      true,
    );

    await expect(adapter.fetchPage(start, tenantId)).resolves.toBe(
      "<html>final</html>",
    );
    expect(requested).toEqual([start, final]);
    expect([...storage.objects.keys()]).toEqual([
      tenantPageKey(tenantId, start),
    ]);
  });

  it("follows up to 5 redirects and rejects a 6th", async () => {
    const chain = (hops: number) =>
      Object.fromEntries(
        Array.from({ length: hops + 1 }, (_, index) => {
          const url = `https://www.example.com/hop${index}`;
          return [
            url,
            index === hops
              ? page("<html>end</html>")
              : redirect(`https://www.example.com/hop${index + 1}`),
          ];
        }),
      );
    const cases = [
      { hops: 5, succeeds: true },
      { hops: 6, succeeds: false },
    ];
    for (const testCase of cases) {
      const storage = new InMemoryPageStorage();
      const { fetcher } = scriptedFetcher(chain(testCase.hops));
      const adapter = new HttpImportPage(
        fetcher as typeof fetch,
        storage,
        undefined,
        true,
      );
      const first = "https://www.example.com/hop0";
      if (testCase.succeeds) {
        await expect(adapter.fetchPage(first, tenantId)).resolves.toBe(
          "<html>end</html>",
        );
        expect(storage.objects.size).toBe(1);
      } else {
        await expect(adapter.fetchPage(first, tenantId)).rejects.toThrow();
        expect(storage.objects.size).toBe(0);
      }
    }
  });

  it("throws and stores nothing when a redirect targets an unsafe URL", async () => {
    const targets = [
      "http://www.example.com/plain",
      "https://127.0.0.1/admin",
      "https://10.0.0.5/",
      "https://localhost/",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/",
      "https://user:secret@www.example.com/a",
      "ftp://www.example.com/a",
    ];
    for (const target of targets) {
      const { fetcher, requested } = scriptedFetcher({
        [start]: redirect(target),
      });
      const storage = new InMemoryPageStorage();
      const adapter = new HttpImportPage(
        fetcher as typeof fetch,
        storage,
        undefined,
        true,
      );
      await expect(
        adapter.fetchPage(start, tenantId),
        target,
      ).rejects.toThrow();
      expect(requested, target).not.toContain(target);
      expect(storage.objects.size, target).toBe(0);
    }
  });

  it("throws and stores nothing when the final response is not successful", async () => {
    const final = "https://www.example.com/final";
    const { fetcher } = scriptedFetcher({
      [start]: redirect(final),
      [final]: new Response("blocked", { status: 503 }),
    });
    const storage = new InMemoryPageStorage();
    const adapter = new HttpImportPage(
      fetcher as typeof fetch,
      storage,
      undefined,
      true,
    );
    await expect(adapter.fetchPage(start, tenantId)).rejects.toThrow();
    expect(storage.objects.size).toBe(0);
  });

  it("requests each hop with redirect set to manual", async () => {
    const fetchStub = vi.fn(async () => page("<html>ok</html>"));
    vi.stubGlobal("fetch", fetchStub);
    const adapter = new HttpImportPage(undefined, undefined, undefined, true);
    await adapter.fetchPage(start, tenantId);
    expect(fetchStub).toHaveBeenCalledWith(
      start,
      expect.objectContaining({ redirect: "manual" }),
    );
  });
});

class FixedHostResolver implements HostResolverPort {
  readonly resolved: string[] = [];
  constructor(private readonly answers: Record<string, string[] | Error>) {}
  async resolve(hostname: string): Promise<string[]> {
    this.resolved.push(hostname);
    const answer = this.answers[hostname];
    if (answer === undefined) throw new Error(`no answer for ${hostname}`);
    if (answer instanceof Error) throw answer;
    return answer;
  }
}

describe("HttpImportPage host resolution", () => {
  const requestedUrl = "https://public.example.com/a";
  const hostname = "public.example.com";

  it("fetches and stores only when the requested host resolves to public addresses", async () => {
    const cases = [
      {
        name: "public address",
        answers: { [hostname]: ["8.8.8.8"] },
        refused: false,
      },
      {
        name: "internal address",
        answers: { [hostname]: ["10.0.0.5"] },
        refused: true,
      },
      {
        name: "name did not resolve",
        answers: { [hostname]: [] },
        refused: true,
      },
      {
        name: "resolver throws",
        answers: { [hostname]: new Error("dns unavailable") },
        refused: true,
        errorMessage: "dns unavailable",
      },
    ];
    for (const testCase of cases) {
      const { fetcher, requested } = scriptedFetcher({
        [requestedUrl]: page("<html>public</html>"),
      });
      const storage = new InMemoryPageStorage();
      const resolver = new FixedHostResolver(testCase.answers);
      const adapter = new HttpImportPage(
        fetcher as typeof fetch,
        storage,
        resolver,
        true,
      );
      const result = adapter.fetchPage(requestedUrl, tenantId);
      expect(resolver.resolved, testCase.name).toEqual([hostname]);
      if (testCase.refused) {
        await expect(result, testCase.name).rejects.toThrow(
          testCase.errorMessage,
        );
        expect(requested, testCase.name).toEqual([]);
        expect(storage.objects.size, testCase.name).toBe(0);
      } else {
        await expect(result, testCase.name).resolves.toBe(
          "<html>public</html>",
        );
        expect(requested, testCase.name).toEqual([requestedUrl]);
        expect([...storage.objects.keys()], testCase.name).toEqual([
          tenantPageKey(tenantId, requestedUrl),
        ]);
      }
    }
  });

  it("consults the resolver for every redirect hop and refuses a hop resolving to an internal address", async () => {
    const internalUrl = "https://internal.example.com/x";
    const { fetcher, requested } = scriptedFetcher({
      [requestedUrl]: redirect(internalUrl),
      [internalUrl]: page("<html>internal</html>"),
    });
    const storage = new InMemoryPageStorage();
    const resolver = new FixedHostResolver({
      [hostname]: ["8.8.8.8"],
      "internal.example.com": ["127.0.0.1"],
    });
    const adapter = new HttpImportPage(
      fetcher as typeof fetch,
      storage,
      resolver,
      true,
    );
    await expect(adapter.fetchPage(requestedUrl, tenantId)).rejects.toThrow();
    expect(resolver.resolved).toEqual([hostname, "internal.example.com"]);
    expect(requested).toEqual([requestedUrl]);
    expect(storage.objects.size).toBe(0);
  });
});
