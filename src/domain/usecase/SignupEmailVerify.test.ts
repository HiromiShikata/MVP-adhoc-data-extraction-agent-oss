import { describe, expect, it } from "vitest";
import { maxSignupCodeAttempts, verifySignupEmail } from "./SignupEmailVerify";
import { sha256Hex } from "./signupCode";

const clock = () => new Date("2026-01-01T12:10:00.000Z");

const record = async (
  overrides: Partial<{
    code: string;
    failedAttempts: number;
    expiresAt: string;
    verifiedAt: string | null;
    completedAt: string | null;
  }> = {},
) => ({
  id: "signup-1",
  email: "owner@example.com",
  codeHash: await sha256Hex(overrides.code ?? "123456"),
  failedAttempts: overrides.failedAttempts ?? 0,
  expiresAt: overrides.expiresAt ?? "2026-01-01T12:30:00.000Z",
  verifiedAt: overrides.verifiedAt ?? null,
  completedAt: overrides.completedAt ?? null,
});

const deps = (stored: Awaited<ReturnType<typeof record>>) => {
  const state = { record: stored, verifiedAt: null as string | null };
  return {
    state,
    signups: {
      findById: async (id: string) =>
        id === state.record.id ? state.record : null,
      incrementFailedAttempts: async () => {
        state.record = {
          ...state.record,
          failedAttempts: state.record.failedAttempts + 1,
        };
        return state.record.failedAttempts;
      },
      markVerified: async (_id: string, verifiedAt: string) => {
        state.verifiedAt = verifiedAt;
      },
    },
    clock,
  };
};

describe("verifySignupEmail", () => {
  it("verifies the matching code and records the UTC time", async () => {
    const d = deps(await record());
    const result = await verifySignupEmail(d, {
      signupId: "signup-1",
      code: "123456",
    });
    expect(result).toEqual({ ok: true, signupId: "signup-1" });
    expect(d.state.verifiedAt).toBe("2026-01-01T12:10:00.000Z");
  });

  it("counts a wrong code and rejects it without verifying", async () => {
    const d = deps(await record());
    const result = await verifySignupEmail(d, {
      signupId: "signup-1",
      code: "000000",
    });
    expect(result).toEqual({ ok: false, reason: "code_mismatch" });
    expect(d.state.record.failedAttempts).toBe(1);
    expect(d.state.verifiedAt).toBeNull();
  });

  it("locks the signup after the maximum number of wrong codes", async () => {
    const d = deps(await record({ failedAttempts: maxSignupCodeAttempts - 1 }));
    const result = await verifySignupEmail(d, {
      signupId: "signup-1",
      code: "000000",
    });
    expect(result).toEqual({ ok: false, reason: "too_many_attempts" });
    const locked = await verifySignupEmail(d, {
      signupId: "signup-1",
      code: "123456",
    });
    expect(locked).toEqual({ ok: false, reason: "too_many_attempts" });
    expect(d.state.verifiedAt).toBeNull();
  });

  it("rejects an expired code", async () => {
    const d = deps(await record({ expiresAt: "2026-01-01T12:05:00.000Z" }));
    const result = await verifySignupEmail(d, {
      signupId: "signup-1",
      code: "123456",
    });
    expect(result).toEqual({ ok: false, reason: "code_expired" });
  });

  it("rejects a second verification and an unknown signup", async () => {
    const verified = deps(
      await record({ verifiedAt: "2026-01-01T12:01:00.000Z" }),
    );
    expect(
      await verifySignupEmail(verified, {
        signupId: "signup-1",
        code: "123456",
      }),
    ).toEqual({ ok: false, reason: "already_verified" });
    const missing = deps(await record());
    expect(
      await verifySignupEmail(missing, { signupId: "other", code: "123456" }),
    ).toEqual({ ok: false, reason: "signup_not_found" });
  });
});
