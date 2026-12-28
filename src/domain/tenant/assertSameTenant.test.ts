import { describe, expect, it } from "vitest";
import { assertSameTenant } from "./assertSameTenant";

describe("tenant isolation", () => {
  it("allows equal tenants and rejects different tenants", () => {
    const cases = [
      {
        userTenantId: "tenant-a",
        resourceTenantId: "tenant-a",
        expectedError: false,
      },
      {
        userTenantId: "tenant-a",
        resourceTenantId: "tenant-b",
        expectedError: true,
      },
    ];

    for (const testCase of cases) {
      if (testCase.expectedError) {
        expect(() =>
          assertSameTenant(testCase.userTenantId, testCase.resourceTenantId),
        ).toThrowError(/tenant/i);
      } else {
        expect(
          assertSameTenant(testCase.userTenantId, testCase.resourceTenantId),
        ).toBeUndefined();
      }
    }
  });

  it("allows a super administrator across tenants", () => {
    const cases = [
      { userTenantId: null, resourceTenantId: "tenant-a", isSuperAdmin: true },
      { userTenantId: null, resourceTenantId: "tenant-b", isSuperAdmin: true },
    ];

    for (const testCase of cases) {
      expect(
        assertSameTenant(testCase.userTenantId, testCase.resourceTenantId, {
          isSuperAdmin: testCase.isSuperAdmin,
        }),
      ).toBeUndefined();
    }
  });
});
