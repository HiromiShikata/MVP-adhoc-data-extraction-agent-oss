import { describe, expect, it } from "vitest";
import {
  TENANT_DATA_RETENTION_DAYS,
  tenantDataPhaseAt,
} from "./tenantDataRetention";

const contractEndedAt = "2026-01-01T00:00:00.000Z";
const nowAfterDays = (days: number) =>
  new Date(Date.parse(contractEndedAt) + days * 86400000).toISOString();

describe("tenantDataPhaseAt", () => {
  it("classifies contract and retention boundaries in UTC", () => {
    const cases = [
      { name: "active contract", endedAt: null, days: 0, phase: "contract" },
      {
        name: "before contract end",
        endedAt: contractEndedAt,
        days: -1,
        phase: "contract",
      },
      {
        name: "89 days after end",
        endedAt: contractEndedAt,
        days: 89,
        phase: "retention",
      },
      {
        name: "90 days after end",
        endedAt: contractEndedAt,
        days: 90,
        phase: "retention",
      },
      {
        name: "91 days after end",
        endedAt: contractEndedAt,
        days: 91,
        phase: "deletable",
      },
    ] as const;

    expect(TENANT_DATA_RETENTION_DAYS).toBe(90);
    for (const testCase of cases) {
      expect(
        tenantDataPhaseAt(testCase.endedAt, nowAfterDays(testCase.days)),
        testCase.name,
      ).toBe(testCase.phase);
    }
  });

  it("rejects an unparsable contract end", () => {
    expect(() =>
      tenantDataPhaseAt("not-a-date", "2026-04-02T00:00:00.000Z"),
    ).toThrow(Error);
  });

  it("rejects an unparsable current time", () => {
    expect(() =>
      tenantDataPhaseAt("2026-01-01T00:00:00.000Z", "not-a-date"),
    ).toThrow(Error);
  });
});
