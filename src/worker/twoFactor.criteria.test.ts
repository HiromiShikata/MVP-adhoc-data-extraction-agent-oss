import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { rfc6238TestSecretBase32 } from "../domain/totp/rfc6238TestSecret.testSupport";
import { totpCodeForStep, totpStepAt } from "../domain/totp/totp";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const enrolledSecret = rfc6238TestSecretBase32;

const setup = async (twoFactorRequired = false, enabled = false) => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save({
    id: "tenant-1",
    name: "Tenant",
    suspended: false,
    monthlyAiCapUsdMicros: 1_000_000,
    twoFactorRequired,
  } as never);
  await dependencies.users.save({
    id: "user-1",
    tenantId: "tenant-1",
    email: "user@example.invalid",
    displayName: "User",
    passwordHash: await testPasswordHasher.hashPassword("password"),
    isSuperAdmin: false,
    suspended: false,
  });
  dependencies.clock.now = () => new Date().toISOString();
  if (enabled) {
    await dependencies.twoFactor.saveSecret({
      userId: "user-1",
      encryptedSecret: await dependencies.cipher.encrypt(enrolledSecret),
      enabledAt: "2026-01-01T00:00:00.000Z",
      lastUsedStep: null,
    });
  }
  return dependencies;
};

const passwordLogin = (app: ReturnType<typeof createWorkerApp>) =>
  requestJson(app, "/api/auth/login", {
    method: "POST",
    body: { email: "user@example.invalid", password: "password" },
  });

const currentTotp = (secret: string) =>
  totpCodeForStep(secret, totpStepAt(Math.floor(Date.now() / 1000)));

const containsKeyAtAnyDepth = (value: unknown, key: string): boolean => {
  if (Array.isArray(value))
    return value.some((item) => containsKeyAtAnyDepth(item, key));
  if (value !== null && typeof value === "object")
    return Object.entries(value).some(
      ([entryKey, entryValue]) =>
        entryKey === key || containsKeyAtAnyDepth(entryValue, key),
    );
  return false;
};

describe("two-factor attempt limit per user", () => {
  it("refuses a challenge issued before the limit, even with the correct code, once five wrong codes came from fresh logins", async () => {
    const failuresToLock = 5;
    const dependencies = await setup(false, true);
    const app = createWorkerApp({
      ...dependencies,
      twoFactorEnabled: true,
    } as never);
    const earlier = await (await passwordLogin(app)).json<{
      twoFactor: { challengeToken: string };
    }>();
    for (let attempt = 0; attempt < failuresToLock; attempt += 1) {
      const fresh = await (await passwordLogin(app)).json<{
        twoFactor: { challengeToken: string };
      }>();
      const wrong = await requestJson(app, "/api/auth/two-factor/verify", {
        method: "POST",
        body: {
          challengeToken: fresh.twoFactor.challengeToken,
          code: "000000",
        },
      });
      expect(wrong.status, `wrong code ${attempt + 1}`).toBe(401);
      expect(await wrong.json()).toMatchObject({
        error: { code: "INVALID_TWO_FACTOR_CODE" },
      });
    }
    const refused = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: earlier.twoFactor.challengeToken,
        code: await currentTotp(enrolledSecret),
      },
    });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({
      error: { code: "TWO_FACTOR_LOCKED" },
    });
    expect(refused.headers.get("set-cookie")).toBeNull();
    const freshAfterLock = await passwordLogin(app);
    expect(freshAfterLock.status).toBe(429);
    expect(await freshAfterLock.json()).toMatchObject({
      error: { code: "TWO_FACTOR_LOCKED" },
    });
  });
});

describe("two-factor login responses", () => {
  it("omits every passwordHash key at any depth from the login, session and me responses", async () => {
    const probes: {
      name: string;
      readBody: (app: ReturnType<typeof createWorkerApp>) => Promise<unknown>;
      twoFactorRequired: boolean;
      enabled: boolean;
    }[] = [
      {
        name: "login",
        readBody: async (app) => (await passwordLogin(app)).json(),
        twoFactorRequired: false,
        enabled: false,
      },
      {
        name: "session after two-factor verify",
        readBody: async (app) => {
          const challenge = await (await passwordLogin(app)).json<{
            twoFactor: { challengeToken: string };
          }>();
          const verified = await requestJson(
            app,
            "/api/auth/two-factor/verify",
            {
              method: "POST",
              body: {
                challengeToken: challenge.twoFactor.challengeToken,
                code: await currentTotp(enrolledSecret),
              },
            },
          );
          return verified.json();
        },
        twoFactorRequired: false,
        enabled: true,
      },
      {
        name: "me",
        readBody: async (app) => {
          const login = await passwordLogin(app);
          return (
            await requestJson(app, "/api/auth/me", {
              headers: { cookie: cookieFrom(login) },
            })
          ).json();
        },
        twoFactorRequired: false,
        enabled: false,
      },
    ];
    for (const probe of probes) {
      const dependencies = await setup(probe.twoFactorRequired, probe.enabled);
      const app = createWorkerApp({
        ...dependencies,
        twoFactorEnabled: true,
      } as never);
      const body = await probe.readBody(app);
      expect(body, probe.name).toHaveProperty("user");
      expect(containsKeyAtAnyDepth(body, "passwordHash"), probe.name).toBe(
        false,
      );
    }
  });
});

describe("two-factor required dependencies", () => {
  it("throws when the worker app is built without the two-factor repository or the secret cipher", async () => {
    const dependencies = await setup(false, true);
    const missingRows: { name: string; override: Record<string, unknown> }[] = [
      { name: "two-factor repository", override: { twoFactor: undefined } },
      { name: "secret cipher", override: { cipher: undefined } },
      { name: "null secret cipher", override: { cipher: null } },
    ];
    const rowsThatBuild = missingRows
      .filter((row) => {
        try {
          createWorkerApp({
            ...dependencies,
            twoFactorEnabled: true,
            ...row.override,
          } as never);
          return true;
        } catch {
          return false;
        }
      })
      .map((row) => row.name);
    expect(rowsThatBuild).toEqual([]);
  });
});

describe("two-factor enrollment secret storage", () => {
  it("persists the enrollment secret encrypted, never as the Base32 value returned to the user", async () => {
    const dependencies = await setup(false, false);
    const app = createWorkerApp({
      ...dependencies,
      twoFactorEnabled: true,
    } as never);
    const session = cookieFrom(await passwordLogin(app));
    const enrollment = await requestJson(app, "/api/me/two-factor/setup", {
      method: "POST",
      headers: { cookie: session },
    });
    expect(enrollment.status).toBeGreaterThanOrEqual(200);
    expect(enrollment.status).toBeLessThan(300);
    const { secret } = await enrollment.json<{ secret: string }>();
    const persisted = await dependencies.twoFactor.findSecretByUserId("user-1");
    expect(persisted).not.toBeNull();
    if (!persisted) throw new Error("persisted secret missing");
    expect(persisted.encryptedSecret).not.toBe(secret);
    expect(persisted.encryptedSecret).not.toContain(secret);
    expect(await dependencies.cipher.decrypt(persisted.encryptedSecret)).toBe(
      secret,
    );
  });
});
