import type { HostResolverPort } from "../../domain/usecase/adapter-interface/network/HostResolverPort";

type DohAnswer = { type: number; data: string };
type DohResponse = { Answer?: DohAnswer[] };

const dohEndpoint = "https://cloudflare-dns.com/dns-query";
const addressRecordTypes = [1, 28];

export class DohHostResolver implements HostResolverPort {
  constructor(
    private readonly fetcher: typeof fetch = fetch.bind(globalThis),
  ) {}

  async resolve(hostname: string): Promise<string[]> {
    const [ipv4Addresses, ipv6Addresses] = await Promise.all([
      this.queryAddresses(hostname, "A"),
      this.queryAddresses(hostname, "AAAA"),
    ]);
    return [...ipv4Addresses, ...ipv6Addresses];
  }

  private async queryAddresses(
    hostname: string,
    recordType: "A" | "AAAA",
  ): Promise<string[]> {
    const query = new URL(dohEndpoint);
    query.searchParams.set("name", hostname);
    query.searchParams.set("type", recordType);
    const response = await this.fetcher(query.href, {
      headers: { accept: "application/dns-json" },
    });
    if (!response.ok)
      throw new Error(
        `DNS-over-HTTPS ${recordType} query returned ${response.status}`,
      );
    const body = (await response.json()) as DohResponse;
    return (body.Answer ?? [])
      .filter((answer) => addressRecordTypes.includes(answer.type))
      .map((answer) => answer.data);
  }
}
