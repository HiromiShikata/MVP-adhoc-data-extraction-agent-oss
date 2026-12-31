import { describe, expect, it } from "vitest";
import { startSignup } from "./SignupStart";

const clock = () => new Date("2026-01-01T12:00:00.000Z");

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
        newToken: () => "token",
      },
      { email },
    );

    expect(result).toEqual({ ok: false, reason: "invalid_email" });
    expect(saved).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("stores only the SHA-256 token hash, expires after 24 hours, and mails the token", async () => {
    const saved: Record<string, unknown>[] = [];
    const sent: Record<string, unknown>[] = [];
    const token = "verification-token";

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
        newToken: () => token,
      },
      { email: "owner@example.com" },
    );
    const expectedHash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
      ),
    )
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");

    expect(result).toEqual({ ok: true });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      email: "owner@example.com",
      tokenHash: expectedHash,
      expiresAt: "2026-01-02T12:00:00.000Z",
      verifiedAt: null,
      completedAt: null,
    });
    expect(saved[0]).not.toHaveProperty("token", token);
    expect(sent).toEqual([
      {
        email: "owner@example.com",
        token,
        expiresAt: "2026-01-02T12:00:00.000Z",
      },
    ]);
  });
});
