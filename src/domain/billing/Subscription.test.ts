import { describe, expect, it } from "vitest";
import {
  judgeTenantUsageAccess,
  type SubscriptionRecord,
  type TenantUsageOperation,
} from "./Subscription";

const record = (
  overrides: Partial<SubscriptionRecord> = {},
): SubscriptionRecord => ({
  tenantId: "tenant-1",
  stripeCustomerId: "cus-1",
  stripeSubscriptionId: "sub-1",
  paidThroughIso: "2026-02-01T00:00:00.000Z",
  cancelAtPeriodEnd: false,
  paymentFailing: false,
  contractEndedAtIso: null,
  ...overrides,
});

describe("judgeTenantUsageAccess", () => {
  it("keeps a tenant that existed before billing was enabled usable without a subscription", () => {
    expect(
      judgeTenantUsageAccess({
        record: record({ paidThroughIso: null, billingGrandfathered: true }),
        nowIso: "2026-01-03T12:00:00.000Z",
        operation: "other",
      }),
    ).toEqual({ allowed: true });
  });

  it("applies the complete access table", () => {
    const cases: {
      name: string;
      record: SubscriptionRecord;
      operation: TenantUsageOperation;
      expected: { allowed: true } | { allowed: false; reason: string };
    }[] = [
      {
        name: "billing is always allowed without a subscription",
        record: record({ paidThroughIso: null }),
        operation: "billing",
        expected: { allowed: true },
      },
      {
        name: "export is always allowed after contract end",
        record: record({ contractEndedAtIso: "2026-01-01T00:00:00.000Z" }),
        operation: "export",
        expected: { allowed: true },
      },
      {
        name: "other is allowed while paid through the future",
        record: record(),
        operation: "other",
        expected: { allowed: true },
      },
      {
        name: "no subscription denies other",
        record: record({ paidThroughIso: null }),
        operation: "other",
        expected: { allowed: false, reason: "no_subscription" },
      },
      {
        name: "a period ending now denies other",
        record: record({ paidThroughIso: "2026-01-01T00:00:00.000Z" }),
        operation: "other",
        expected: { allowed: false, reason: "period_expired" },
      },
      {
        name: "a payment failure denies other",
        record: record({ paymentFailing: true }),
        operation: "other",
        expected: { allowed: false, reason: "payment_failed" },
      },
      {
        name: "a contract end denies other",
        record: record({ contractEndedAtIso: "2026-01-01T00:00:00.000Z" }),
        operation: "other",
        expected: { allowed: false, reason: "contract_ended" },
      },
      {
        name: "cancel at period end does not deny before the paid period ends",
        record: record({ cancelAtPeriodEnd: true }),
        operation: "other",
        expected: { allowed: true },
      },
      {
        name: "billing remains allowed for every denial reason",
        record: record({
          paymentFailing: true,
          contractEndedAtIso: "2026-01-01T00:00:00.000Z",
          paidThroughIso: null,
        }),
        operation: "billing",
        expected: { allowed: true },
      },
    ];
    for (const testCase of cases) {
      expect(
        judgeTenantUsageAccess({
          record: testCase.record,
          nowIso: "2026-01-01T00:00:00.000Z",
          operation: testCase.operation,
        }),
        testCase.name,
      ).toEqual(testCase.expected);
    }
  });
});
