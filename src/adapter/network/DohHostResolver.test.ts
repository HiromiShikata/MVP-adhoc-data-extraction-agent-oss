import { describe, expect, it } from "vitest";
import { DohHostResolver } from "./DohHostResolver";

const dohAnswer = (type: number, data: string) => ({
  name: "example.com.",
  type,
  TTL: 300,
  data,
});

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/dns-json" },
  });

type RecordedCall = { url: string; accept: string | null };

const recordingFetcher = (respond: (url: URL) => Response) => {
  const calls: RecordedCall[] = [];
  const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({ url, accept: new Headers(init?.headers).get("accept") });
    return respond(new URL(url));
  };
  return { fetcher: fetcher as typeof fetch, calls };
};

const answersByType = (
  answers: Record<string, { status?: number; body: unknown }>,
) =>
  recordingFetcher((url) => {
    const entry = answers[url.searchParams.get("type") ?? ""];
    return jsonResponse(entry?.body ?? { Status: 3 }, entry?.status ?? 200);
  });

describe("DohHostResolver.resolve", () => {
  it("returns the data of every A and AAAA answer and ignores other record types", async () => {
    const cases = [
      {
        name: "A and AAAA answers both returned",
        answers: {
          A: {
            body: {
              Status: 0,
              Answer: [
                dohAnswer(5, "alias.example."),
                dohAnswer(1, "8.8.8.8"),
                dohAnswer(1, "8.8.4.4"),
              ],
            },
          },
          AAAA: {
            body: {
              Status: 0,
              Answer: [dohAnswer(28, "2606:4700:4700::1111")],
            },
          },
        },
        expected: ["8.8.4.4", "8.8.8.8", "2606:4700:4700::1111"],
      },
      {
        name: "A answer only",
        answers: {
          A: { body: { Status: 0, Answer: [dohAnswer(1, "1.1.1.1")] } },
          AAAA: { body: { Status: 0 } },
        },
        expected: ["1.1.1.1"],
      },
    ];
    for (const testCase of cases) {
      const { fetcher } = answersByType(testCase.answers);
      const addresses = await new DohHostResolver(fetcher).resolve(
        "example.com",
      );
      expect([...addresses].sort(), testCase.name).toEqual(
        [...testCase.expected].sort(),
      );
    }
  });

  it("returns an empty list when the name has no records of either type", async () => {
    const { fetcher } = answersByType({
      A: { body: { Status: 3 } },
      AAAA: { body: { Status: 3 } },
    });
    await expect(
      new DohHostResolver(fetcher).resolve("missing.example"),
    ).resolves.toEqual([]);
  });

  it("rejects when the DNS-over-HTTPS service answers with a non-OK status", async () => {
    const cases = [500, 429, 403];
    for (const status of cases) {
      const { fetcher } = answersByType({
        A: { status, body: { Status: 2 } },
        AAAA: { body: { Status: 0 } },
      });
      await expect(
        new DohHostResolver(fetcher).resolve("example.com"),
        String(status),
      ).rejects.toThrow(String(status));
    }
  });

  it("rejects when the response body is not valid JSON", async () => {
    const fetcher = (async () =>
      new Response("<html>not dns</html>", {
        status: 200,
        headers: { "content-type": "application/dns-json" },
      })) as typeof fetch;
    await expect(
      new DohHostResolver(fetcher).resolve("example.com"),
    ).rejects.toThrow();
  });

  it("queries the A and AAAA types for the hostname with the DNS JSON accept header", async () => {
    const { fetcher, calls } = answersByType({
      A: { body: { Status: 0 } },
      AAAA: { body: { Status: 0 } },
    });
    await new DohHostResolver(fetcher).resolve("example.com");
    const queried = calls.map((call) => {
      const url = new URL(call.url);
      return {
        origin: url.origin,
        path: url.pathname,
        name: url.searchParams.get("name"),
        type: url.searchParams.get("type"),
        accept: call.accept,
      };
    });
    expect(queried).toEqual([
      {
        origin: "https://cloudflare-dns.com",
        path: "/dns-query",
        name: "example.com",
        type: "A",
        accept: "application/dns-json",
      },
      {
        origin: "https://cloudflare-dns.com",
        path: "/dns-query",
        name: "example.com",
        type: "AAAA",
        accept: "application/dns-json",
      },
    ]);
  });
});
