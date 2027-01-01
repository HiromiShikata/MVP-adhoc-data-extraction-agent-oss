import { describe, expect, it } from "vitest";
import { completeSignup } from "./SignupComplete";

const clock = () => new Date("2026-01-03T12:00:00.000Z");

describe("completeSignup", () => {
  it.each([
    {
      name: "unverified email",
      verifiedAt: null,
      termsAgreed: true,
      termsVersion: "v1",
      expected: "email_not_verified",
    },
    {
      name: "terms not agreed",
      verifiedAt: "2026-01-03T11:00:00.000Z",
      termsAgreed: false,
      termsVersion: "v1",
      expected: "terms_not_agreed",
    },
    {
      name: "terms version mismatch",
      verifiedAt: "2026-01-03T11:00:00.000Z",
      termsAgreed: true,
      termsVersion: "v0",
      expected: "terms_version_mismatch",
    },
    {
      name: "email already registered",
      verifiedAt: "2026-01-03T11:00:00.000Z",
      existingEmailUser: true,
      termsAgreed: true,
      termsVersion: "v1",
      expected: "email_already_registered",
    },
    {
      name: "claimed by a concurrent request",
      verifiedAt: "2026-01-03T11:00:00.000Z",
      claimLost: true,
      termsAgreed: true,
      termsVersion: "v1",
      expected: "already_completed",
    },
    {
      name: "already completed",
      verifiedAt: "2026-01-03T11:00:00.000Z",
      completedAt: "2026-01-03T11:30:00.000Z",
      termsAgreed: true,
      termsVersion: "v1",
      expected: "already_completed",
    },
  ])("rejects $name without creating tenant or user", async (testCase) => {
    const signup = {
      id: "signup-1",
      email: "owner@example.com",
      verifiedAt: testCase.verifiedAt,
      completedAt: testCase.completedAt ?? null,
    };
    const tenants: unknown[] = [];
    const users: unknown[] = [];
    const result = await completeSignup(
      {
        signups: {
          findById: async () => signup,
          markCompleted: async () => !testCase.claimLost,
          releaseCompletion: async () => undefined,
        },
        tenants: { save: async (record: unknown) => tenants.push(record) },
        users: {
          findByEmail: async () =>
            testCase.existingEmailUser ? { id: "existing-user" } : null,
          save: async (record: unknown) => users.push(record),
        },
        clock,
        newId: (() => {
          let next = 0;
          return () => `id-${++next}`;
        })(),
        currentTermsVersion: "v1",
        monthlyAiCapUsdMicros: 20_000_000,
        passwordHasher: {
          hashPassword: async (value: string) => `hashed:${value}`,
        },
      },
      {
        signupId: "signup-1",
        ownerName: "Owner",
        password: "correct-horse-battery",
        termsVersion: testCase.termsVersion,
        termsAgreed: testCase.termsAgreed,
      },
    );
    expect(result).toEqual({ ok: false, reason: testCase.expected });
    expect(tenants).toEqual([]);
    expect(users).toEqual([]);
  });

  it("rejects a password shorter than 8 characters without creating tenant or user", async () => {
    const tenants: unknown[] = [];
    const users: unknown[] = [];
    const result = await completeSignup(
      {
        signups: {
          findById: async () => ({
            id: "signup-1",
            email: "owner@example.com",
            verifiedAt: "2026-01-03T11:00:00.000Z",
            completedAt: null,
          }),
          markCompleted: async () => true,
          releaseCompletion: async () => undefined,
        },
        tenants: { save: async (record: unknown) => tenants.push(record) },
        users: {
          findByEmail: async () => null,
          save: async (record: unknown) => users.push(record),
        },
        clock,
        newId: () => "id",
        currentTermsVersion: "v1",
        monthlyAiCapUsdMicros: 20_000_000,
        passwordHasher: { hashPassword: async (value: string) => value },
      },
      {
        signupId: "signup-1",
        ownerName: "Owner",
        password: "short",
        termsVersion: "v1",
        termsAgreed: true,
      },
    );
    expect(result).toEqual({ ok: false, reason: "password_length_invalid" });
    expect(tenants).toEqual([]);
    expect(users).toEqual([]);
  });

  it("creates one tenant and one Owner user and records the agreed terms and UTC time", async () => {
    const signup = {
      id: "signup-1",
      email: "owner@example.com",
      verifiedAt: "2026-01-03T11:00:00.000Z",
      completedAt: null,
    };
    const tenants: Record<string, unknown>[] = [];
    const users: Record<string, unknown>[] = [];
    const completed: string[] = [];
    const result = await completeSignup(
      {
        signups: {
          findById: async () => signup,
          markCompleted: async (id: string) => {
            completed.push(id);
            return true;
          },
          releaseCompletion: async () => undefined,
        },
        tenants: {
          save: async (record: Record<string, unknown>) => tenants.push(record),
        },
        users: {
          findByEmail: async () => null,
          save: async (record: Record<string, unknown>) => users.push(record),
        },
        clock,
        newId: (() => {
          let next = 0;
          return () => `id-${++next}`;
        })(),
        currentTermsVersion: "v1",
        monthlyAiCapUsdMicros: 20_000_000,
        passwordHasher: {
          hashPassword: async (value: string) => `hashed:${value}`,
        },
      },
      {
        signupId: "signup-1",
        ownerName: "Owner",
        password: "correct-horse-battery",
        termsVersion: "v1",
        termsAgreed: true,
      },
    );

    expect(result).toEqual({ ok: true, tenantId: "id-1", ownerUserId: "id-2" });
    expect(tenants).toEqual([
      expect.objectContaining({
        id: "id-1",
        agreedTermsVersion: "v1",
        termsAgreedAt: "2026-01-03T12:00:00.000Z",
        monthlyAiCapUsdMicros: 20_000_000,
      }),
    ]);
    expect(users).toEqual([
      expect.objectContaining({
        id: "id-2",
        tenantId: "id-1",
        email: "owner@example.com",
        displayName: "Owner",
        passwordHash: "hashed:correct-horse-battery",
        role: "Owner",
      }),
    ]);
    expect(completed).toEqual(["signup-1"]);
  });

  it("releases the completion claim when writing the Owner user fails", async () => {
    const released: Array<[string, string]> = [];
    const signup = {
      id: "signup-1",
      email: "owner@example.com",
      verifiedAt: "2026-01-03T11:00:00.000Z",
      completedAt: null,
    };
    await expect(
      completeSignup(
        {
          signups: {
            findById: async () => signup,
            markCompleted: async () => true,
            releaseCompletion: async (id: string, completedAt: string) => {
              released.push([id, completedAt]);
            },
          },
          tenants: { save: async () => undefined },
          users: {
            findByEmail: async () => null,
            save: async () => {
              throw new Error("write failed");
            },
          },
          clock,
          newId: () => "id",
          currentTermsVersion: "v1",
          monthlyAiCapUsdMicros: 20_000_000,
          passwordHasher: { hashPassword: async (value: string) => value },
        },
        {
          signupId: "signup-1",
          ownerName: "Owner",
          password: "long-enough-password",
          termsVersion: "v1",
          termsAgreed: true,
        },
      ),
    ).rejects.toThrow("write failed");
    expect(released).toEqual([["signup-1", "2026-01-03T12:00:00.000Z"]]);
  });
});
