import { describe, expect, it, vi } from "vitest";
import { runScheduledTenantDataDeletion } from "./index";

describe("runScheduledTenantDataDeletion", () => {
  it("runs only when tenant data deletion is explicitly enabled", async () => {
    const cases = [
      { flag: undefined, expectedRan: false },
      { flag: "", expectedRan: false },
      { flag: "false", expectedRan: false },
      { flag: "true", expectedRan: true },
    ];

    for (const testCase of cases) {
      const deleteExpired = vi.fn(async () => undefined);
      const environment = {
        DB: {},
        FILES: {},
        ...(testCase.flag === undefined
          ? {}
          : { TENANT_DATA_DELETION_ENABLED: testCase.flag }),
      } as Parameters<typeof runScheduledTenantDataDeletion>[0];

      const ran = await runScheduledTenantDataDeletion(
        environment,
        Date.UTC(2027, 0, 1),
        deleteExpired,
      );

      expect(ran).toBe(testCase.expectedRan);
      if (testCase.expectedRan) {
        expect(deleteExpired).toHaveBeenCalledOnce();
      } else {
        expect(deleteExpired).not.toHaveBeenCalled();
      }
    }
  });

  it("passes the scheduled time as an ISO string", async () => {
    const scheduledTime = Date.UTC(2027, 0, 1, 3, 0, 0);
    const deleteExpired = vi.fn(async () => undefined);
    const environment = {
      DB: {},
      FILES: {},
      TENANT_DATA_DELETION_ENABLED: "true",
    } as Parameters<typeof runScheduledTenantDataDeletion>[0];

    await runScheduledTenantDataDeletion(
      environment,
      scheduledTime,
      deleteExpired,
    );

    expect(deleteExpired).toHaveBeenCalledOnce();
    expect(deleteExpired.mock.calls[0]?.[1]).toBe(
      new Date(scheduledTime).toISOString(),
    );
  });
});
