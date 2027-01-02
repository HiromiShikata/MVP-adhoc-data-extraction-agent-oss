import { describe, expect, it } from "vitest";
import { sha256Hex } from "../crypto/sha256Hex";
import { rfc6238TestSecretBase32 } from "../totp/rfc6238TestSecret.testSupport";
import { totpCodeForStep, totpStepAt } from "../totp/totp";
import type {
  TwoFactorLockoutRecord,
  TwoFactorRepository,
  UserTotpSecretRecord,
} from "./adapter-interface/repository/TwoFactorRepository";
import type { SecretCipher } from "./adapter-interface/SecretCipher";
import {
  confirmTwoFactorEnrollment,
  disableTwoFactor,
  startTwoFactorEnrollment,
} from "./TwoFactorEnrollment";

class MemoryCipher implements SecretCipher {
  async encrypt(plainText: string) {
    return `encrypted:${plainText}`;
  }
  async decrypt(cipherText: string) {
    return cipherText.replace("encrypted:", "");
  }
}
class MemoryTwoFactorRepository implements TwoFactorRepository {
  lockouts = new Map<string, TwoFactorLockoutRecord>();
  async findLockout(userId: string) {
    return this.lockouts.get(userId) ?? null;
  }
  lockCounts = new Map<string, number>();
  async reserveTwoFactorAttempt(input: TwoFactorAttemptReservationInput) {
    const current = this.lockouts.get(input.userId);
    if (current?.lockedUntil && current.lockedUntil > input.nowIso) return null;
    const failedAttempts = (current?.failedAttempts ?? 0) + 1;
    const lockCount = this.lockCounts.get(input.userId) ?? 0;
    const locks = failedAttempts >= input.maxAttempts;
    this.lockCounts.set(input.userId, locks ? lockCount + 1 : lockCount);
    this.lockouts.set(input.userId, {
      userId: input.userId,
      failedAttempts,
      lockedUntil: locks
        ? (input.lockedUntilCandidates[
            Math.min(lockCount, input.lockedUntilCandidates.length - 1)
          ] ?? null)
        : (current?.lockedUntil ?? null),
    });
    return failedAttempts;
  }
  async clearLockout(userId: string) {
    this.lockCounts.set(userId, 0);
    this.lockouts.set(userId, { userId, failedAttempts: 0, lockedUntil: null });
  }
  secrets = new Map<string, UserTotpSecretRecord>();
  codes = new Map<string, string[]>();
  async findSecretByUserId(userId: string) {
    return this.secrets.get(userId) ?? null;
  }
  async saveSecret(record: UserTotpSecretRecord) {
    this.secrets.set(record.userId, record);
  }
  async deleteSecret(userId: string) {
    this.secrets.delete(userId);
    this.codes.delete(userId);
  }
  async replaceRecoveryCodes(userId: string, codeHashes: string[]) {
    this.codes.set(userId, codeHashes);
  }
  async consumeRecoveryCode() {
    return false;
  }
  async saveChallenge() {}
  async findChallengeByTokenHash() {
    return null;
  }
  async updateChallenge() {}
  async deleteChallenge() {}
}

describe("two-factor enrollment", () => {
  it("starts, confirms, replaces a pending enrollment, and blocks a second enabled start", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    const cipher = new MemoryCipher();
    const first = await startTwoFactorEnrollment(
      { twoFactor, cipher },
      {
        userId: "user-1",
        accountName: "user@example.invalid",
        issuer: "Acme",
      },
    );
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error("enrollment did not start");
    expect(first).toHaveProperty("secret");
    expect(first).not.toHaveProperty("secretBase32");
    expect(first.recoveryCodes).toHaveLength(10);
    expect(new Set(first.recoveryCodes).size).toBe(10);
    for (const recoveryCode of first.recoveryCodes)
      expect(recoveryCode).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    expect(twoFactor.codes.get("user-1")).toEqual(
      expect.arrayContaining(
        await Promise.all(
          first.recoveryCodes.map(async (recoveryCode) =>
            sha256Hex(recoveryCode.replace(/[ -]/g, "").toLowerCase()),
          ),
        ),
      ),
    );
    const second = await startTwoFactorEnrollment(
      { twoFactor, cipher },
      {
        userId: "user-1",
        accountName: "user@example.invalid",
        issuer: "Acme",
      },
    );
    expect(second.ok).toBe(true);
    if (!second.ok) throw new Error("enrollment did not start");
    const confirmation = await confirmTwoFactorEnrollment(
      { twoFactor, cipher },
      {
        userId: "user-1",
        code: await totpCodeForStep(second.secret, totpStepAt(59)),
        nowUnixSeconds: 59,
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(confirmation.ok).toBe(true);
    const enabled = await startTwoFactorEnrollment(
      { twoFactor, cipher },
      {
        userId: "user-1",
        accountName: "user@example.invalid",
        issuer: "Acme",
      },
    );
    expect(enabled).toEqual({ ok: false, reason: "already_enabled" });
  });

  it("returns explicit enrollment and code errors", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    const cipher = new MemoryCipher();
    await expect(
      confirmTwoFactorEnrollment(
        { twoFactor, cipher },
        {
          userId: "missing",
          code: "000000",
          nowUnixSeconds: 59,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "no_pending_enrollment" });
    await startTwoFactorEnrollment(
      { twoFactor, cipher },
      { userId: "user-1", accountName: "a", issuer: "Acme" },
    );
    await expect(
      confirmTwoFactorEnrollment(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "000000",
          nowUnixSeconds: 59,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_code" });
  });

  it("disables only with a valid code and reports not enabled", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    const cipher = new MemoryCipher();
    await expect(
      disableTwoFactor(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "000000",
          nowUnixSeconds: 59,
          nowIso: new Date(59 * 1000).toISOString(),
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "not_enabled" });
    twoFactor.secrets.set("user-1", {
      userId: "user-1",
      encryptedSecret: `encrypted:${rfc6238TestSecretBase32}`,
      enabledAt: "2026-01-01T00:00:00.000Z",
      lastUsedStep: 0,
    });
    await expect(
      disableTwoFactor(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "000000",
          nowUnixSeconds: 59,
          nowIso: new Date(59 * 1000).toISOString(),
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_code" });
    await expect(
      disableTwoFactor(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "287082",
          nowUnixSeconds: 59,
          nowIso: new Date(59 * 1000).toISOString(),
        },
      ),
    ).resolves.toEqual({ ok: true });
    expect(twoFactor.secrets.has("user-1")).toBe(false);
  });

  it("counts wrong disable codes per user, locks, and accepts the correct code after expiry", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    const cipher = new MemoryCipher();
    const nowUnixSeconds = 59;
    twoFactor.secrets.set("user-1", {
      userId: "user-1",
      encryptedSecret: `encrypted:${rfc6238TestSecretBase32}`,
      enabledAt: "2026-01-01T00:00:00.000Z",
      lastUsedStep: null,
    });

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(
        disableTwoFactor(
          { twoFactor, cipher },
          {
            userId: "user-1",
            code: "000000",
            nowUnixSeconds,
            nowIso: new Date(nowUnixSeconds * 1000).toISOString(),
          },
        ),
      ).resolves.toEqual({ ok: false, reason: "invalid_code" });
    }
    expect(await twoFactor.findLockout("user-1")).toMatchObject({
      userId: "user-1",
      failedAttempts: 5,
    });
    const locked = await disableTwoFactor(
      { twoFactor, cipher },
      {
        userId: "user-1",
        code: "287082",
        nowUnixSeconds,
        nowIso: new Date(nowUnixSeconds * 1000).toISOString(),
      },
    );
    expect(locked.ok).toBe(false);
    expect(twoFactor.secrets.has("user-1")).toBe(true);

    const admitted = await disableTwoFactor(
      { twoFactor, cipher },
      {
        userId: "user-1",
        code: "523596",
        nowUnixSeconds: 959,
        nowIso: new Date(959 * 1000).toISOString(),
      },
    );
    expect(admitted).toEqual({ ok: true });
    expect(await twoFactor.findLockout("user-1")).toEqual({
      userId: "user-1",
      failedAttempts: 0,
      lockedUntil: null,
    });
  });

  it("counts wrong enrollment codes per user and clears the count after success", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    const cipher = new MemoryCipher();
    twoFactor.secrets.set("user-1", {
      userId: "user-1",
      encryptedSecret: `encrypted:${rfc6238TestSecretBase32}`,
      enabledAt: null,
      lastUsedStep: null,
    });

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await expect(
        confirmTwoFactorEnrollment(
          { twoFactor, cipher },
          {
            userId: "user-1",
            code: "000000",
            nowUnixSeconds: 59,
            nowIso: "2026-01-01T00:00:00.000Z",
          },
        ),
      ).resolves.toEqual({ ok: false, reason: "invalid_code" });
    }
    expect(await twoFactor.findLockout("user-1")).toMatchObject({
      userId: "user-1",
      failedAttempts: 3,
    });
    await expect(
      confirmTwoFactorEnrollment(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "287082",
          nowUnixSeconds: 59,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      ),
    ).resolves.toEqual({ ok: true });
    expect(await twoFactor.findLockout("user-1")).toEqual({
      userId: "user-1",
      failedAttempts: 0,
      lockedUntil: null,
    });
  });
});
