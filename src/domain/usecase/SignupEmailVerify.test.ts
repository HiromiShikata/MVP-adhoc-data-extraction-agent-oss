import { describe, expect, it } from "vitest";
import { verifySignupEmail } from "./SignupEmailVerify";

const clock = () => new Date("2026-01-02T12:00:00.000Z");

describe("verifySignupEmail", () => {
  it.each([
    {
      token: "unknown",
      records: [],
      expected: { ok: false, reason: "token_not_found" },
    },
    {
      token: "expired-token",
      records: [
        {
          id: "signup-1",
          tokenHash: "expired-token",
          expiresAt: "2026-01-02T11:59:59.999Z",
          verifiedAt: null,
          completedAt: null,
        },
      ],
      expected: { ok: false, reason: "token_expired" },
    },
  ])("rejects $token", async ({ token, records, expected }) => {
    const result = await verifySignupEmail(
      {
        signups: {
          findByTokenHash: async (value: string) =>
            records.find((record) => record.tokenHash === value) ?? null,
          markVerified: async () => undefined,
        },
        clock,
      },
      { token },
    );
    expect(result).toEqual(expected);
  });

  it("verifies a valid token once and rejects its second use", async () => {
    const record = {
      id: "signup-1",
      tokenHash: "token",
      expiresAt: "2026-01-03T12:00:00.000Z",
      verifiedAt: null as string | null,
      completedAt: null,
    };
    const result = await verifySignupEmail(
      {
        signups: {
          findByTokenHash: async () => record,
          markVerified: async (_id: string, verifiedAt: string) => {
            record.verifiedAt = verifiedAt;
          },
        },
        clock,
      },
      { token: "token" },
    );
    const second = await verifySignupEmail(
      {
        signups: {
          findByTokenHash: async () => record,
          markVerified: async () => undefined,
        },
        clock,
      },
      { token: "token" },
    );

    expect(result).toEqual({ ok: true, signupId: "signup-1" });
    expect(record.verifiedAt).toBe("2026-01-02T12:00:00.000Z");
    expect(second).toEqual({ ok: false, reason: "token_already_used" });
  });
});
