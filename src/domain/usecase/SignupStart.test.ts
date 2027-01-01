import { describe, expect, it } from "vitest";
import { startSignup } from "./SignupStart";

const clock = () => new Date("2026-01-01T12:00:00.000Z");

const sha256Hex = async (value: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

describe("startSignup", () => {
  it.each([
    { email: "", name: "empty email" },
    { email: "local", name: "missing at sign" },
    { email: "@example.com", name: "empty local part" },
    { email: "local@", name: "empty domain part" },
  ])("rejects $name without storing or mailing", async ({ email }) => {
    const saved: unknown[] = [];
    const sent: unknown[] = [];

    const result = await startSignup(
      {
        signups: { save: async (record: unknown) => saved.push(record) },
        mailer: {
          sendVerificationEmail: async (message: unknown) => sent.push(message),
        },
        clock,
        newId: () => "signup-1",
      },
      { email },
    );

    expect(result).toEqual({ ok: false, reason: "invalid_email" });
    expect(saved).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("stores only the SHA-256 hash of a six-digit code, expires after 30 minutes, and mails the code", async () => {
    const saved: Record<string, unknown>[] = [];
    const sent: Record<string, unknown>[] = [];

    const result = await startSignup(
      {
        signups: {
          save: async (record: Record<string, unknown>) => saved.push(record),
        },
        mailer: {
          sendVerificationEmail: async (message: Record<string, unknown>) =>
            sent.push(message),
        },
        clock,
        newId: () => "signup-1",
      },
      { email: "owner@example.com" },
    );

    expect(result).toEqual({
      ok: true,
      signupId: "signup-1",
      expiresAt: "2026-01-01T12:30:00.000Z",
    });
    expect(sent).toHaveLength(1);
    const code = String(sent[0]?.code);
    expect(code).toMatch(/^[0-9]{6}$/);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      id: "signup-1",
      email: "owner@example.com",
      codeHash: await sha256Hex(code),
      failedAttempts: 0,
      expiresAt: "2026-01-01T12:30:00.000Z",
      verifiedAt: null,
      completedAt: null,
    });
    expect(saved[0]).not.toHaveProperty("code");
    expect(sent[0]).toEqual({
      email: "owner@example.com",
      code,
      expiresAt: "2026-01-01T12:30:00.000Z",
    });
  });
});
