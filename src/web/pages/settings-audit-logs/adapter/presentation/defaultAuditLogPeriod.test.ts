import { describe, expect, it } from "vitest";
import { defaultAuditLogPeriod } from "./auditLogPage";

describe("default audit log period", () => {
  it("starts at the first day of the month and ends at 23:59 of the given day, in local time", () => {
    const now = new Date(2026, 11, 28, 15, 30);
    expect(defaultAuditLogPeriod(now)).toEqual({
      from: new Date(2026, 11, 1, 0, 0).toISOString(),
      to: new Date(2026, 11, 28, 23, 59).toISOString(),
    });
  });

  it("keeps the from bound before the to bound", () => {
    const period = defaultAuditLogPeriod(new Date(2026, 0, 31, 9, 0));
    expect(Date.parse(period.from)).toBeLessThan(Date.parse(period.to));
  });
});
