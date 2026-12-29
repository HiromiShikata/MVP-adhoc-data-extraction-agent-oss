import { describe, expect, it } from "vitest";
import { destinationAfterLogin } from "./TwoFactor";

describe("destinationAfterLogin", () => {
  it("sends a super admin without a tenant to the tenant list", () => {
    expect(destinationAfterLogin({ isSuperAdmin: true, tenantId: null })).toBe(
      "/admin/tenants",
    );
  });

  it("sends a tenant user to the requests page", () => {
    expect(destinationAfterLogin({ isSuperAdmin: false, tenantId: "t1" })).toBe(
      "/requests",
    );
  });

  it("sends a missing user to the requests page", () => {
    expect(destinationAfterLogin(null)).toBe("/requests");
  });
});
