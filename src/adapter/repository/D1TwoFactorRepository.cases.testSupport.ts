import { expect, it } from "vitest";
import {
  isTwoFactorLockedOut,
  recordTwoFactorUserFailure,
} from "../../domain/usecase/TwoFactorLockout";
import { D1TwoFactorRepository } from "./D1TwoFactorRepository";

const seedUser = async (database: D1Database): Promise<void> => {
  await database
    .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
    .bind("tenant-1", "Tenant", "2026-01-01T00:00:00.000Z")
    .run();
  await database
    .prepare(
      "INSERT INTO users (id, tenant_id, email, display_name, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(
      "user-1",
      "tenant-1",
      "user@example.invalid",
      "User",
      "2026-01-01T00:00:00.000Z",
    )
    .run();
};

export const defineD1TwoFactorRepositoryCases = (
  getDatabase: () => D1Database,
) => {
  it("persists encrypted secrets and challenges", async () => {
    const database = getDatabase();
    await seedUser(database);
    const repository = new D1TwoFactorRepository(database);
    await repository.saveSecret({
      userId: "user-1",
      encryptedSecret: "ciphertext",
      enabledAt: null,
      lastUsedStep: null,
    });
    expect(await repository.findSecretByUserId("user-1")).toEqual({
      userId: "user-1",
      encryptedSecret: "ciphertext",
      enabledAt: null,
      lastUsedStep: null,
    });
    await repository.saveChallenge({
      tokenHash: "token-hash",
      userId: "user-1",
      mode: "verify",
      expiresAt: "2026-01-01T00:05:00.000Z",
      failedAttempts: 0,
    });
    await expect(
      repository.findChallengeByTokenHash("token-hash"),
    ).resolves.toMatchObject({ userId: "user-1", mode: "verify" });
    await repository.deleteSecret("user-1");
    await expect(repository.findSecretByUserId("user-1")).resolves.toBeNull();
  });

  it("replaces and consumes recovery-code hashes exactly once and deletes them with the secret", async () => {
    const database = getDatabase();
    await seedUser(database);
    const repository = new D1TwoFactorRepository(database);
    await repository.replaceRecoveryCodes("user-1", ["hash-a", "hash-b"]);
    await expect(
      repository.consumeRecoveryCode("user-1", "hash-a"),
    ).resolves.toBe(true);
    await expect(
      repository.consumeRecoveryCode("user-1", "hash-a"),
    ).resolves.toBe(false);
    await expect(
      repository.consumeRecoveryCode("user-1", "hash-b"),
    ).resolves.toBe(true);
    await repository.replaceRecoveryCodes("user-1", ["hash-c"]);
    await repository.saveSecret({
      userId: "user-1",
      encryptedSecret: "ciphertext",
      enabledAt: "2026-01-01T00:00:00.000Z",
      lastUsedStep: null,
    });
    await repository.deleteSecret("user-1");
    await expect(
      repository.consumeRecoveryCode("user-1", "hash-c"),
    ).resolves.toBe(false);
  });

  it("counts concurrent second-factor failures for one user without lost updates", async () => {
    const database = getDatabase();
    await seedUser(database);
    const repository = new D1TwoFactorRepository(database);
    const nowIso = "2026-01-01T00:00:00.000Z";
    const concurrentFailures = 6;
    await Promise.all(
      Array.from({ length: concurrentFailures }, () =>
        recordTwoFactorUserFailure(
          { twoFactor: repository },
          { userId: "user-1", nowIso },
        ),
      ),
    );
    await expect(
      isTwoFactorLockedOut(
        { twoFactor: repository },
        { userId: "user-1", nowIso },
      ),
    ).resolves.toBe(true);
  });
};
