import { describe, expect, it } from "vitest";
import { checkResolvedAddresses } from "./resolvedAddressCheck";

const internal = { ok: false, reason: "internal_address" } as const;
const allowed = { ok: true } as const;

describe("checkResolvedAddresses", () => {
  it("refuses a list in which any address is internal and allows public-only lists", () => {
    const cases: { name: string; addresses: string[]; expected: unknown }[] = [
      {
        name: "IPv4 loopback 127/8",
        addresses: ["127.0.0.1"],
        expected: internal,
      },
      {
        name: "IPv4 loopback 127/8 upper end",
        addresses: ["127.255.255.254"],
        expected: internal,
      },
      { name: "IPv4 10/8", addresses: ["10.0.0.5"], expected: internal },
      {
        name: "IPv4 10/8 upper end",
        addresses: ["10.255.255.255"],
        expected: internal,
      },
      {
        name: "IPv4 172.16/12 lower end",
        addresses: ["172.16.0.1"],
        expected: internal,
      },
      {
        name: "IPv4 172.16/12 upper end",
        addresses: ["172.31.255.255"],
        expected: internal,
      },
      {
        name: "IPv4 192.168/16",
        addresses: ["192.168.1.1"],
        expected: internal,
      },
      {
        name: "IPv4 link-local 169.254/16",
        addresses: ["169.254.169.254"],
        expected: internal,
      },
      {
        name: "IPv4 0/8 unspecified",
        addresses: ["0.0.0.0"],
        expected: internal,
      },
      { name: "IPv4 0/8 non-zero", addresses: ["0.1.2.3"], expected: internal },
      {
        name: "IPv4 carrier-grade NAT 100.64/10 lower end",
        addresses: ["100.64.0.1"],
        expected: internal,
      },
      {
        name: "IPv4 carrier-grade NAT 100.64/10 upper end",
        addresses: ["100.127.255.255"],
        expected: internal,
      },
      { name: "IPv6 loopback ::1", addresses: ["::1"], expected: internal },
      { name: "IPv6 unspecified ::", addresses: ["::"], expected: internal },
      {
        name: "IPv6 unique local fc00::/7",
        addresses: ["fc00::1"],
        expected: internal,
      },
      {
        name: "IPv6 unique local fd00::/8",
        addresses: ["fd12:3456::1"],
        expected: internal,
      },
      {
        name: "IPv6 link-local fe80::/10",
        addresses: ["fe80::1"],
        expected: internal,
      },
      {
        name: "IPv6 link-local fe80::/10 upper end",
        addresses: ["febf::1"],
        expected: internal,
      },
      {
        name: "IPv4-mapped IPv6 loopback",
        addresses: ["::ffff:127.0.0.1"],
        expected: internal,
      },
      {
        name: "IPv4-mapped IPv6 10/8",
        addresses: ["::ffff:10.0.0.1"],
        expected: internal,
      },
      {
        name: "IPv4-mapped IPv6 192.168/16",
        addresses: ["::ffff:192.168.1.1"],
        expected: internal,
      },
      {
        name: "IPv4-mapped IPv6 loopback in hex form",
        addresses: ["::ffff:7f00:1"],
        expected: internal,
      },
      {
        name: "IPv4 public 8.8.8.8",
        addresses: ["8.8.8.8"],
        expected: allowed,
      },
      {
        name: "IPv4 public 1.1.1.1",
        addresses: ["1.1.1.1"],
        expected: allowed,
      },
      {
        name: "IPv4 just below 172.16/12",
        addresses: ["172.15.255.255"],
        expected: allowed,
      },
      {
        name: "IPv4 just above 172.16/12",
        addresses: ["172.32.0.1"],
        expected: allowed,
      },
      {
        name: "IPv4 just above 192.168/16",
        addresses: ["192.169.0.1"],
        expected: allowed,
      },
      {
        name: "IPv4 just below 100.64/10",
        addresses: ["100.63.255.255"],
        expected: allowed,
      },
      {
        name: "IPv4 just above 100.64/10",
        addresses: ["100.128.0.1"],
        expected: allowed,
      },
      {
        name: "IPv4 just above 169.254/16",
        addresses: ["169.255.0.1"],
        expected: allowed,
      },
      {
        name: "IPv6 public 2606:4700:4700::1111",
        addresses: ["2606:4700:4700::1111"],
        expected: allowed,
      },
      {
        name: "IPv6 public 2001:4860:4860::8888",
        addresses: ["2001:4860:4860::8888"],
        expected: allowed,
      },
      {
        name: "IPv4-mapped IPv6 of a public address",
        addresses: ["::ffff:8.8.8.8"],
        expected: allowed,
      },
      {
        name: "two public addresses",
        addresses: ["8.8.8.8", "2606:4700:4700::1111"],
        expected: allowed,
      },
      {
        name: "public address followed by internal address",
        addresses: ["8.8.8.8", "10.0.0.1"],
        expected: internal,
      },
      {
        name: "internal IPv6 after public IPv6",
        addresses: ["2606:4700:4700::1111", "::1"],
        expected: internal,
      },
      {
        name: "name did not resolve to any address",
        addresses: [],
        expected: { ok: false, reason: "unresolved_host" },
      },
    ];
    for (const testCase of cases) {
      expect(checkResolvedAddresses(testCase.addresses), testCase.name).toEqual(
        testCase.expected,
      );
    }
  });
});
