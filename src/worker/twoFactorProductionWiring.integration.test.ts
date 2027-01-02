import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { productionPasswordHasher } from "../domain/password/passwordHash";
import { rfc6238TestSecretBase32 } from "../domain/totp/rfc6238TestSecret.testSupport";
import { totpCodeForStep, totpStepAt } from "../domain/totp/totp";
import { createWorkerApp } from "./app";
import { cookieFrom, requestJson } from "./app.testSupport";
import { dependencies } from "./index";

const migratedDatabase = async () => {
  const directory = await mkdtemp(join(tmpdir(), "worker-two-factor-"));
  const configPath = join(directory, "wrangler.toml");
  await writeFile(
    configPath,
    [
      'name = "worker-two-factor-test"',
      'compatibility_date = "2026-12-01"',
      "[[d1_databases]]",
      'binding = "DB"',
      'database_name = "worker-two-factor-test"',
      'database_id = "00000000-0000-0000-0000-000000000000"',
    ].join("\n"),
  );
  const platform = await import("wrangler").then(({ getPlatformProxy }) =>
    getPlatformProxy({ configPath, persist: false, remoteBindings: false }),
  );
  const migrationFiles = (
    await readdir(new URL("../../migrations/", import.meta.url))
  )
    .filter((file) => {
      const numericPrefix = file.match(/^(\d+)_.*\.sql$/)?.[1];
      return numericPrefix !== undefined && Number(numericPrefix) <= 11;
    })
    .sort();
  for (const migrationFile of migrationFiles) {
    const migration = await readFile(
      new URL(`../../migrations/${migrationFile}`, import.meta.url),
      "utf8",
    );
    await platform.env.DB.exec(migration);
  }
  return { platform, directory };
};

const enrolledSecret = rfc6238TestSecretBase32;
const failureLimit = 5;

const seedPasswordUser = async (database: D1Database) => {
  await database
    .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
    .bind("tenant-1", "Tenant", "2026-01-01T00:00:00.000Z")
    .run();
  await database
    .prepare(
      "INSERT INTO users (id, tenant_id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(
      "user-1",
      "tenant-1",
      "user@example.invalid",
      "User",
      await productionPasswordHasher.hashPassword("password"),
      "2026-01-01T00:00:00.000Z",
    )
    .run();
};

const productionDependencies = (database: D1Database) =>
  dependencies({
    DB: database,
    AI: { run: async () => ({}) } as never,
    FILES: {} as never,
    TOTP_ENCRYPTION_KEY: btoa(String.fromCharCode(...new Uint8Array(32))),
    ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT: "true",
  });

const productionApp = (database: D1Database) =>
  createWorkerApp({
    ...productionDependencies(database),
    gitCommit: "test",
    twoFactorEnabled: true,
  } as never);

const passwordChallenge = async (app: ReturnType<typeof productionApp>) => {
  const login = await requestJson(app, "/api/auth/login", {
    method: "POST",
    body: { email: "user@example.invalid", password: "password" },
  });
  const body = await login.json<{ twoFactor: { challengeToken: string } }>();
  return body.twoFactor.challengeToken;
};

describe("two-factor enrollment under production wiring", () => {
  it("enrolls a password user from the signed-in settings page with a setup call and a TOTP enable call", async () => {
    const { platform, directory } = await migratedDatabase();
    try {
      await seedPasswordUser(platform.env.DB);
      const app = productionApp(platform.env.DB);
      const login = await requestJson(app, "/api/auth/login", {
        method: "POST",
        body: { email: "user@example.invalid", password: "password" },
      });
      expect(login.status).toBe(200);
      expect(await login.json()).not.toHaveProperty("twoFactor");
      const session = cookieFrom(login);

      const setup = await requestJson(app, "/api/me/two-factor/setup", {
        method: "POST",
        headers: { cookie: session },
      });
      expect(setup.status).toBe(200);
      const setupBody = await setup.json<Record<string, unknown>>();
      expect(
        Object.keys(setupBody).filter((key) => /email/i.test(key)),
      ).toEqual([]);
      expect(typeof setupBody.secret).toBe("string");

      const enable = await requestJson(app, "/api/me/two-factor/enable", {
        method: "POST",
        headers: { cookie: session },
        body: {
          code: await totpCodeForStep(
            String(setupBody.secret),
            totpStepAt(Math.floor(Date.now() / 1000)),
          ),
        },
      });
      expect(enable.status).toBe(200);
    } finally {
      await platform.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it("signs in and disables two-factor authentication with recovery codes on real D1", async () => {
    const { platform, directory } = await migratedDatabase();
    try {
      await seedPasswordUser(platform.env.DB);
      const app = productionApp(platform.env.DB);
      const initialLogin = await requestJson(app, "/api/auth/login", {
        method: "POST",
        body: { email: "user@example.invalid", password: "password" },
      });
      expect(initialLogin.status).toBe(200);
      const session = cookieFrom(initialLogin);

      const setup = await requestJson(app, "/api/me/two-factor/setup", {
        method: "POST",
        headers: { cookie: session },
      });
      expect(setup.status).toBe(200);
      const setupBody = await setup.json<{
        secret: string;
        recoveryCodes: string[];
      }>();

      const enable = await requestJson(app, "/api/me/two-factor/enable", {
        method: "POST",
        headers: { cookie: session },
        body: {
          code: await totpCodeForStep(
            setupBody.secret,
            totpStepAt(Math.floor(Date.now() / 1000)),
          ),
        },
      });
      expect(enable.status).toBe(200);

      const login = await requestJson(app, "/api/auth/login", {
        method: "POST",
        body: { email: "user@example.invalid", password: "password" },
      });
      expect(login.status).toBe(200);
      const loginBody = await login.json<{
        twoFactor: { challengeToken: string };
      }>();
      const verified = await requestJson(app, "/api/auth/two-factor/verify", {
        method: "POST",
        body: {
          challengeToken: loginBody.twoFactor.challengeToken,
          code: setupBody.recoveryCodes[0],
        },
      });
      expect(verified.status).toBe(200);
      const verifiedSession = cookieFrom(verified);

      const disabled = await requestJson(app, "/api/me/two-factor/disable", {
        method: "POST",
        headers: { cookie: verifiedSession },
        body: { code: setupBody.recoveryCodes[1] },
      });
      expect(disabled.status).toBe(204);
    } finally {
      await platform.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 180_000);

  it("admits at most the failure limit of second-factor code checks when wrong guesses race on real D1", async () => {
    const raceCount = 12;
    const { platform, directory } = await migratedDatabase();
    try {
      await seedPasswordUser(platform.env.DB);
      const productionDeps = productionDependencies(platform.env.DB);
      await productionDeps.twoFactor.saveSecret({
        userId: "user-1",
        encryptedSecret: await productionDeps.cipher.encrypt(enrolledSecret),
        enabledAt: "2026-01-01T00:00:00.000Z",
        lastUsedStep: null,
      });
      const app = createWorkerApp({
        ...productionDeps,
        gitCommit: "test",
        twoFactorEnabled: true,
      } as never);
      const racingTokens: string[] = [];
      for (let index = 0; index < raceCount; index += 1)
        racingTokens.push(await passwordChallenge(app));
      const reservedToken = await passwordChallenge(app);

      const responses = await Promise.all(
        racingTokens.map((challengeToken) =>
          requestJson(app, "/api/auth/two-factor/verify", {
            method: "POST",
            body: { challengeToken, code: "000000" },
          }),
        ),
      );
      const outcomes = await Promise.all(
        responses.map(async (response) => ({
          status: response.status,
          code: (await response.json<{ error: { code: string } }>()).error.code,
        })),
      );
      expect(
        outcomes.filter((outcome) => outcome.code === "INVALID_TWO_FACTOR_CODE")
          .length,
        "wrong-code responses",
      ).toBe(failureLimit);
      expect(
        outcomes.filter((outcome) => outcome.status === 429).length,
        "429 responses",
      ).toBe(raceCount - failureLimit);

      const correctAfterRace = await requestJson(
        app,
        "/api/auth/two-factor/verify",
        {
          method: "POST",
          body: {
            challengeToken: reservedToken,
            code: await totpCodeForStep(
              enrolledSecret,
              totpStepAt(Math.floor(Date.now() / 1000)),
            ),
          },
        },
      );
      expect(correctAfterRace.status).toBe(429);
      expect(await correctAfterRace.json()).toMatchObject({
        error: { code: "TWO_FACTOR_LOCKED" },
      });
    } finally {
      await platform.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 60_000);

  it("admits exactly one wrong guess when wrong guesses race on real D1 right after the first lock expires", async () => {
    const raceCount = 12;
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const { platform, directory } = await migratedDatabase();
    try {
      await seedPasswordUser(platform.env.DB);
      const productionDeps = productionDependencies(platform.env.DB);
      await productionDeps.twoFactor.saveSecret({
        userId: "user-1",
        encryptedSecret: await productionDeps.cipher.encrypt(enrolledSecret),
        enabledAt: "2026-01-01T00:00:00.000Z",
        lastUsedStep: null,
      });
      const app = createWorkerApp({
        ...productionDeps,
        gitCommit: "test",
        twoFactorEnabled: true,
        clock: { now: () => new Date(clock.ms).toISOString() },
      } as never);
      for (let guess = 1; guess <= failureLimit; guess += 1) {
        const wrong = await requestJson(app, "/api/auth/two-factor/verify", {
          method: "POST",
          body: {
            challengeToken: await passwordChallenge(app),
            code: "000000",
          },
        });
        expect(wrong.status, `wrong guess ${guess}`).toBe(401);
      }

      clock.ms = startMs + 15 * 60 * 1000;
      const racingTokens: string[] = [];
      for (let index = 0; index < raceCount; index += 1)
        racingTokens.push(await passwordChallenge(app));
      const responses = await Promise.all(
        racingTokens.map((challengeToken) =>
          requestJson(app, "/api/auth/two-factor/verify", {
            method: "POST",
            body: { challengeToken, code: "000000" },
          }),
        ),
      );
      const statuses = responses.map((response) => response.status);
      expect(
        statuses.filter((status) => status === 401).length,
        "wrong-code responses after expiry",
      ).toBe(1);
      expect(
        statuses.filter((status) => status === 429).length,
        "429 responses after expiry",
      ).toBe(raceCount - 1);
    } finally {
      await platform.dispose();
      await rm(directory, { recursive: true, force: true });
    }
  }, 60_000);
});
