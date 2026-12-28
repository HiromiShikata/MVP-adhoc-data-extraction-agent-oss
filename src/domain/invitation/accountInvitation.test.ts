import { describe, expect, it } from "vitest";
import { invitationExpiresAt, isInvitationUsable } from "./accountInvitation";

describe("account invitation", () => {
  it("calculates expiration exactly 72 hours after issuance", () => {
    const cases = [
      ["2026-01-01T00:00:00.000Z", "2026-01-04T00:00:00.000Z"],
      ["2026-06-15T12:34:56.789Z", "2026-06-18T12:34:56.789Z"],
    ];

    for (const [issuedAtIso, expected] of cases) {
      expect(invitationExpiresAt(issuedAtIso)).toBe(expected);
    }
  });

  it("accepts only unused invitations before expiration", () => {
    const cases = [
      {
        name: "before expiration and unused",
        invitation: {
          expiresAt: "2026-01-04T00:00:00.000Z",
          usedAt: null,
        },
        nowIso: "2026-01-03T23:59:59.999Z",
        expected: true,
      },
      {
        name: "at expiration",
        invitation: {
          expiresAt: "2026-01-04T00:00:00.000Z",
          usedAt: null,
        },
        nowIso: "2026-01-04T00:00:00.000Z",
        expected: false,
      },
      {
        name: "used before expiration",
        invitation: {
          expiresAt: "2026-01-04T00:00:00.000Z",
          usedAt: "2026-01-02T00:00:00.000Z",
        },
        nowIso: "2026-01-03T00:00:00.000Z",
        expected: false,
      },
    ];

    for (const testCase of cases) {
      expect(
        isInvitationUsable(testCase.invitation, testCase.nowIso),
        testCase.name,
      ).toBe(testCase.expected);
    }
  });
});
