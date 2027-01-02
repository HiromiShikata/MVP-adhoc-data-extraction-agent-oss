import { describe, expect, it } from "vitest";
import { sha256Hex } from "../domain/crypto/sha256Hex";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { rfc6238TestSecretBase32 } from "../domain/totp/rfc6238TestSecret.testSupport";
import { totpCodeForStep, totpStepAt } from "../domain/totp/totp";
import { issueTwoFactorChallenge } from "../domain/usecase/TwoFactorLoginChallenge";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const setup = async (
  twoFactorRequired = false,
  enabled = false,
  twoFactorEnabled?: boolean,
) => {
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
      encryptedSecret: await dependencies.cipher.encrypt(
        rfc6238TestSecretBase32,
      ),
      enabledAt: "2026-01-01T00:00:00.000Z",
      lastUsedStep: null,
    });
  }
  if (twoFactorEnabled !== undefined) {
    (dependencies as { twoFactorEnabled?: boolean }).twoFactorEnabled =
      twoFactorEnabled;
  }
  return dependencies;
};

const enrolledSecret = rfc6238TestSecretBase32;

const passwordLogin = (app: ReturnType<typeof createWorkerApp>) =>
  requestJson(app, "/api/auth/login", {
    method: "POST",
    body: { email: "user@example.invalid", password: "password" },
  });

const passwordChallenge = async (app: ReturnType<typeof createWorkerApp>) => {
  const login = await passwordLogin(app);
  const body = await login.json<{
    twoFactor: { challengeToken: string };
  }>();
  return body.twoFactor.challengeToken;
};

const currentTotp = (secret: string) =>
  totpCodeForStep(secret, totpStepAt(Math.floor(Date.now() / 1000)));

const totpAt = (secret: string, ms: number) =>
  totpCodeForStep(secret, totpStepAt(Math.floor(ms / 1000)));

const challengeAt = async (
  dependencies: ReturnType<typeof createInMemoryDependencies>,
  ms: number,
) =>
  (
    await issueTwoFactorChallenge(
      { twoFactor: dependencies.twoFactor as never },
      { userId: "user-1", mode: "verify", nowIso: new Date(ms).toISOString() },
    )
  ).token;

const minuteMs = 60_000;

const wrongGuess = (
  app: ReturnType<typeof createWorkerApp>,
  challengeToken: string,
) =>
  requestJson(app, "/api/auth/two-factor/verify", {
    method: "POST",
    body: { challengeToken, code: "000000" },
  });

describe("two-factor worker HTTP API", () => {
  it("returns ten recovery codes and stores only their normalized hashes during setup", async () => {
    const dependencies = await setup(false, false, true);
    const app = createWorkerApp(dependencies as never);
    const session = cookieFrom(await passwordLogin(app));
    const response = await requestJson(app, "/api/me/two-factor/setup", {
      method: "POST",
      headers: { cookie: session },
    });
    const body = await response.json<{
      secret: string;
      otpauthUri: string;
      recoveryCodes: string[];
    }>();
    expect(response.status).toBe(200);
    expect(body).toEqual({
      secret: expect.any(String),
      otpauthUri: expect.any(String),
      recoveryCodes: expect.arrayContaining([
        expect.stringMatching(/^[a-z0-9]{4}-[a-z0-9]{4}$/),
      ]),
    });
    expect(body.recoveryCodes).toHaveLength(10);
    const stored = dependencies.twoFactor.recoveryCodes.get("user-1");
    expect(stored).toEqual(
      new Set(
        await Promise.all(
          body.recoveryCodes.map((code) =>
            sha256Hex(code.replace(/[ -]/g, "").toLowerCase()),
          ),
        ),
      ),
    );
  });

  it("does not read two-factor storage when the feature flag is off", async () => {
    const dependencies = await setup(false, false, false);
    dependencies.twoFactor.findLockout = async () => {
      throw new Error("two-factor storage must not be read");
    };
    dependencies.twoFactor.findSecretByUserId = async () => {
      throw new Error("two-factor storage must not be read");
    };
    const app = createWorkerApp(dependencies as never);
    const response = await passwordLogin(app);
    expect(response.status).toBe(200);
    expect(cookieFrom(response)).toMatch(/^session=/);
  });

  it("defaults two-factor authentication to off when the setting is absent", async () => {
    const dependencies = await setup(false, true);
    const app = createWorkerApp(dependencies as never);
    const login = await passwordLogin(app);
    expect(login.status).toBe(200);
    expect(cookieFrom(login)).toMatch(/^session=/);
    expect(await login.json()).not.toHaveProperty("twoFactor");

    const routes: { method: string; path: string; body?: unknown }[] = [
      { method: "GET", path: "/api/me/two-factor" },
      { method: "POST", path: "/api/me/two-factor/setup" },
      {
        method: "POST",
        path: "/api/me/two-factor/enable",
        body: { code: "000000" },
      },
      {
        method: "POST",
        path: "/api/me/two-factor/disable",
        body: { code: "000000" },
      },
      {
        method: "POST",
        path: "/api/auth/two-factor/verify",
        body: { challengeToken: "unknown-challenge", code: "000000" },
      },
    ];
    for (const route of routes) {
      const actual = await requestJson(app, route.path, route);
      const unknown = await requestJson(
        app,
        "/api/no-such-route-for-default-two-factor-check",
        route,
      );
      expect({
        status: actual.status,
        contentType: actual.headers.get("content-type"),
        body: await actual.text(),
      }).toEqual({
        status: unknown.status,
        contentType: unknown.headers.get("content-type"),
        body: await unknown.text(),
      });
    }
  });

  it("accepts a recovery code once at login and records its audit action", async () => {
    const dependencies = await setup(false, true, true);
    const recoveryCode = "a7k2-9mzq";
    dependencies.twoFactor.recoveryCodes.set(
      "user-1",
      new Set([await sha256Hex("a7k29mzq")]),
    );
    const app = createWorkerApp(dependencies as never);
    const token = await passwordChallenge(app);
    const verified = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: { challengeToken: token, code: recoveryCode.toUpperCase() },
    });
    expect(verified.status).toBe(200);
    expect(cookieFrom(verified)).toMatch(/^session=/);
    expect(dependencies.twoFactor.recoveryCodes.get("user-1")).toEqual(
      new Set(),
    );
    expect(dependencies.state.auditLogs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "two_factor.recovery_code.use" }),
      ]),
    );
    const replay = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: { challengeToken: token, code: recoveryCode },
    });
    expect(replay.status).toBe(401);
  });

  it("counts wrong recovery codes toward the five-attempt login lockout", async () => {
    const dependencies = await setup(false, true, true);
    const app = createWorkerApp(dependencies as never);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await requestJson(app, "/api/auth/two-factor/verify", {
        method: "POST",
        body: {
          challengeToken: await passwordChallenge(app),
          code: "bad-recovery",
        },
      });
      expect(response.status, `wrong recovery code ${attempt}`).toBe(401);
    }
    expect((await passwordLogin(app)).status).toBe(429);
  });
  it("requires a verification challenge at login and completes TOTP without a two-factor audit entry", async () => {
    const dependencies = await setup(false, true, true);
    const app = createWorkerApp(dependencies as never);
    const login = await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: "user@example.invalid", password: "password" },
    });
    expect(login.status).toBe(200);
    const body = await login.json<{
      twoFactor: { mode: string; challengeToken: string; expiresAt: string };
    }>();
    expect(body.twoFactor.mode).toBe("verify");
    expect(login.headers.get("set-cookie")).toBeNull();
    const verified = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: body.twoFactor.challengeToken,
        code: await totpCodeForStep(
          rfc6238TestSecretBase32,
          totpStepAt(Math.floor(Date.now() / 1000)),
        ),
      },
    });
    expect(verified.status).toBe(200);
    expect(cookieFrom(verified)).toMatch(/^session=/);
    const verifiedBody = await verified.json<{
      user: Record<string, unknown>;
    }>();
    expect(verifiedBody.user).not.toHaveProperty("passwordHash");
    expect(
      dependencies.state.auditLogs.filter((entry) =>
        entry.action.startsWith("two_factor."),
      ).length,
    ).toBe(0);
  });

  it("issues a session at password login for a user without a second factor, even when the legacy tenant flag is set", async () => {
    const dependencies = await setup(true, false, true);
    const app = createWorkerApp(dependencies as never);
    const login = await passwordLogin(app);
    expect(login.status).toBe(200);
    const body = await login.json<Record<string, unknown>>();
    expect(body).not.toHaveProperty("twoFactor");
    expect(body).toHaveProperty("user");
    expect(cookieFrom(login)).toMatch(/^session=/);
  });

  it("refuses setup without a session and returns no secret", async () => {
    const dependencies = await setup(true, false, true);
    const app = createWorkerApp(dependencies as never);
    const setupWithoutSession = await requestJson(
      app,
      "/api/me/two-factor/setup",
      { method: "POST" },
    );
    expect(setupWithoutSession.status).toBeGreaterThanOrEqual(400);
    expect(setupWithoutSession.status).toBeLessThan(500);
    expect(await setupWithoutSession.json()).not.toHaveProperty("secret");
  });

  it("does not accept the removed tenant two-factor setting in the tenant settings call", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.tenants.save({
      id: "tenant-1",
      name: "Tenant",
      suspended: false,
      monthlyAiCapUsdMicros: 1_000_000,
    } as never);
    await dependencies.users.save({
      id: "admin-1",
      tenantId: "tenant-1",
      email: "admin@example.invalid",
      displayName: "Admin",
      passwordHash: await testPasswordHasher.hashPassword("password"),
      isSuperAdmin: true,
      suspended: false,
    });
    dependencies.clock.now = () => new Date().toISOString();
    const app = createWorkerApp(dependencies as never);
    const login = await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: "admin@example.invalid", password: "password" },
    });
    const response = await requestJson(app, "/api/tenant/settings", {
      method: "PATCH",
      headers: { cookie: `${cookieFrom(login)}; tenant_context=tenant-1` },
      body: { twoFactorRequired: true },
    });
    if (response.status === 200) {
      const body = await response.json<{ settings: Record<string, unknown> }>();
      expect(body.settings).not.toHaveProperty("twoFactorRequired");
      const stored = dependencies.state.tenants
        .filter((record) => record.id === "tenant-1")
        .at(-1);
      expect(stored).not.toHaveProperty("twoFactorRequired");
    } else {
      expect(response.status).toBeGreaterThanOrEqual(400);
    }
  });

  it("counts each wrong second-factor guess and locks the user on the fifth", async () => {
    const failureLimit = 5;
    const dependencies = await setup(false, true, true);
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= failureLimit; guess += 1) {
      const challengeToken = await passwordChallenge(app);
      const wrong = await requestJson(app, "/api/auth/two-factor/verify", {
        method: "POST",
        body: { challengeToken, code: "000000" },
      });
      expect(wrong.status, `wrong guess ${guess}`).toBe(401);
      const lockout = await dependencies.twoFactor.findLockout("user-1");
      if (guess < failureLimit)
        expect(lockout, `lockout after guess ${guess}`).toEqual({
          userId: "user-1",
          failedAttempts: guess,
          lockedUntil: null,
        });
      else
        expect(
          lockout?.lockedUntil ?? null,
          "lockedUntil after the fifth guess",
        ).not.toBeNull();
    }
    expect((await passwordLogin(app)).status).toBe(429);
  });

  it("clears the failure count when a correct second-factor code is accepted before the limit", async () => {
    const dependencies = await setup(false, true, true);
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= 3; guess += 1) {
      const wrong = await requestJson(app, "/api/auth/two-factor/verify", {
        method: "POST",
        body: { challengeToken: await passwordChallenge(app), code: "000000" },
      });
      expect(wrong.status, `wrong guess ${guess}`).toBe(401);
    }
    const verified = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: await passwordChallenge(app),
        code: await currentTotp(enrolledSecret),
      },
    });
    expect(verified.status).toBe(200);
    expect(await dependencies.twoFactor.findLockout("user-1")).toEqual({
      userId: "user-1",
      failedAttempts: 0,
      lockedUntil: null,
    });
  });

  it("records one auth.login.success entry for a successful second-factor login and none for a failed one", async () => {
    const cases = [
      { name: "successful", code: "current", expectedStatus: 200, entries: 1 },
      { name: "failed", code: "wrong", expectedStatus: 401, entries: 0 },
    ];
    for (const testCase of cases) {
      const dependencies = await setup(false, true, true);
      const app = createWorkerApp(dependencies as never);
      const verified = await requestJson(app, "/api/auth/two-factor/verify", {
        method: "POST",
        body: {
          challengeToken: await passwordChallenge(app),
          code:
            testCase.code === "current"
              ? await currentTotp(enrolledSecret)
              : "000000",
        },
      });
      expect(verified.status, testCase.name).toBe(testCase.expectedStatus);
      expect(
        dependencies.state.auditLogs.filter(
          (entry) =>
            entry.action === "auth.login.success" && entry.userId === "user-1",
        ),
        testCase.name,
      ).toHaveLength(testCase.entries);
    }
  });

  it("locks a user for a period after five wrong codes, even across new logins", async () => {
    const dependencies = await setup(false, true, true);
    const app = createWorkerApp(dependencies as never);
    const login = async () =>
      requestJson(app, "/api/auth/login", {
        method: "POST",
        body: { email: "user@example.invalid", password: "password" },
      });
    const first = await (await login()).json<{
      twoFactor: { challengeToken: string };
    }>();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const wrong = await requestJson(app, "/api/auth/two-factor/verify", {
        method: "POST",
        body: {
          challengeToken: first.twoFactor.challengeToken,
          code: "000000",
        },
      });
      expect(wrong.status).toBe(401);
    }
    const blocked = await login();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("set-cookie")).toBeNull();
  });

  it("locks the user for exactly 15 minutes from the fifth wrong code and admits a login at expiry", async () => {
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const dependencies = await setup(false, true, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= 5; guess += 1) {
      const wrong = await wrongGuess(app, await passwordChallenge(app));
      expect(wrong.status, `wrong guess ${guess}`).toBe(401);
    }
    expect(
      (await dependencies.twoFactor.findLockout("user-1"))?.lockedUntil,
    ).toBe(new Date(startMs + 15 * minuteMs).toISOString());
    clock.ms = startMs + 15 * minuteMs - 1000;
    expect((await passwordLogin(app)).status).toBe(429);
    clock.ms = startMs + 15 * minuteMs;
    expect((await passwordLogin(app)).status).toBe(200);
  });

  it("keeps the failure count across days and new logins, since only a successful second-factor verification resets it", async () => {
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const dependencies = await setup(false, true, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= 3; guess += 1) {
      const wrong = await wrongGuess(app, await passwordChallenge(app));
      expect(wrong.status, `wrong guess ${guess}`).toBe(401);
    }
    clock.ms = startMs + 3 * 24 * 60 * minuteMs;
    for (let guess = 4; guess <= 5; guess += 1) {
      const wrong = await wrongGuess(app, await passwordChallenge(app));
      expect(wrong.status, `wrong guess ${guess}`).toBe(401);
    }
    expect(
      (await dependencies.twoFactor.findLockout("user-1"))?.lockedUntil,
    ).toBe(new Date(clock.ms + 15 * minuteMs).toISOString());
    expect((await passwordLogin(app)).status).toBe(429);
  });

  it("re-locks at once on a single wrong code after the lock expires", async () => {
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const dependencies = await setup(false, true, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= 5; guess += 1)
      await wrongGuess(app, await passwordChallenge(app));
    clock.ms = startMs + 15 * minuteMs;
    const relock = await wrongGuess(app, await passwordChallenge(app));
    expect(relock.status).toBe(401);
    expect(await relock.json()).toMatchObject({
      error: { code: "INVALID_TWO_FACTOR_CODE" },
    });
    const lockedUntil = (await dependencies.twoFactor.findLockout("user-1"))
      ?.lockedUntil;
    expect(Date.parse(lockedUntil ?? "")).toBeGreaterThan(clock.ms);
    expect((await passwordLogin(app)).status).toBe(429);
  });

  it("admits the correct code at the first lock's expiry and issues a session", async () => {
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const dependencies = await setup(false, true, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= 5; guess += 1)
      await wrongGuess(app, await passwordChallenge(app));
    clock.ms = startMs + 15 * minuteMs;
    const verified = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: await passwordChallenge(app),
        code: await totpAt(enrolledSecret, clock.ms),
      },
    });
    expect(verified.status).toBe(200);
    expect(verified.headers.get("set-cookie")).toMatch(/^session=/);
    expect(await dependencies.twoFactor.findLockout("user-1")).toEqual({
      userId: "user-1",
      failedAttempts: 0,
      lockedUntil: null,
    });
  });

  it("refuses a wrong code after expiry with 401, sets a 30-minute lock, and a correct code is refused 29 minutes later but admitted 31 minutes later", async () => {
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const dependencies = await setup(false, true, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= 5; guess += 1)
      await wrongGuess(app, await passwordChallenge(app));
    clock.ms = startMs + 15 * minuteMs;
    const relock = await wrongGuess(app, await passwordChallenge(app));
    expect(relock.status).toBe(401);
    expect(
      (await dependencies.twoFactor.findLockout("user-1"))?.lockedUntil,
    ).toBe(new Date(startMs + 45 * minuteMs).toISOString());
    clock.ms = startMs + 44 * minuteMs;
    const during = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: await challengeAt(dependencies, clock.ms),
        code: await totpAt(enrolledSecret, clock.ms),
      },
    });
    expect(during.status).toBe(429);
    clock.ms = startMs + 46 * minuteMs;
    const after = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: await challengeAt(dependencies, clock.ms),
        code: await totpAt(enrolledSecret, clock.ms),
      },
    });
    expect(after.status).toBe(200);
  });

  it("clears the attempt count and the lock on a correct code, so five further wrong codes are needed before the next lock", async () => {
    const dependencies = await setup(false, true, true);
    const app = createWorkerApp(dependencies as never);
    for (let guess = 1; guess <= 4; guess += 1)
      expect(
        (await wrongGuess(app, await passwordChallenge(app))).status,
        `wrong guess ${guess}`,
      ).toBe(401);
    const verified = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: await passwordChallenge(app),
        code: await currentTotp(enrolledSecret),
      },
    });
    expect(verified.status).toBe(200);
    for (let guess = 1; guess <= 4; guess += 1)
      expect(
        (await wrongGuess(app, await passwordChallenge(app))).status,
        `further wrong guess ${guess}`,
      ).toBe(401);
    expect((await passwordLogin(app)).status).toBe(200);
    expect(
      (await wrongGuess(app, await passwordChallenge(app))).status,
      "fifth further wrong guess",
    ).toBe(401);
    expect((await passwordLogin(app)).status).toBe(429);
  });

  it("doubles the lock duration on each further lock from 15 minutes and caps it at 24 hours", async () => {
    const expectedLockMinutes = [15, 30, 60, 120, 240, 480, 960, 1440, 1440];
    const clock = { ms: Date.parse("2026-01-01T00:00:00.000Z") };
    const dependencies = await setup(false, true, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    const durations: number[] = [];
    for (let lock = 0; lock < expectedLockMinutes.length; lock += 1) {
      const lockStartMs = clock.ms;
      const challengeTokens: string[] = [];
      for (let guess = 1; guess <= 5; guess += 1)
        challengeTokens.push(await passwordChallenge(app));
      for (const [index, challengeToken] of challengeTokens.entries()) {
        const wrong = await wrongGuess(app, challengeToken);
        if (lock === 0)
          expect(wrong.status, `lock ${lock} guess ${index + 1}`).toBe(401);
      }
      const lockedUntilMs = Date.parse(
        (await dependencies.twoFactor.findLockout("user-1"))?.lockedUntil ?? "",
      );
      durations.push((lockedUntilMs - lockStartMs) / minuteMs);
      clock.ms = lockedUntilMs;
    }
    expect(durations).toEqual(expectedLockMinutes);
  }, 120_000);

  it("omits password hashes from successful two-factor verification", async () => {
    const dependencies = await setup(false, true, true);
    const app = createWorkerApp(dependencies as never);
    const login = await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: "user@example.invalid", password: "password" },
    });
    const loginBody = await login.json<{
      twoFactor: { challengeToken: string };
    }>();
    const verified = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: {
        challengeToken: loginBody.twoFactor.challengeToken,
        code: await totpCodeForStep(
          rfc6238TestSecretBase32,
          totpStepAt(Math.floor(Date.now() / 1000)),
        ),
      },
    });
    expect(verified.status).toBe(200);
    const verifiedBody = await verified.json<{
      user: Record<string, unknown>;
    }>();
    expect(verifiedBody.user).not.toHaveProperty("passwordHash");
  });

  it("enrolls from the signed-in settings page, enables and disables with TOTP codes, and records the enable audit entry", async () => {
    const dependencies = await setup(false, false, true);
    const app = createWorkerApp(dependencies as never);
    const login = await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: "user@example.invalid", password: "password" },
    });
    const session = cookieFrom(login);
    const setupResponse = await requestJson(app, "/api/me/two-factor/setup", {
      method: "POST",
      headers: { cookie: session },
    });
    expect(setupResponse.status).toBe(200);
    const setupBody = await setupResponse.json<{ secret: string }>();
    const enabled = await requestJson(app, "/api/me/two-factor/enable", {
      method: "POST",
      headers: { cookie: session },
      body: {
        code: await totpCodeForStep(
          setupBody.secret,
          totpStepAt(Math.floor(Date.now() / 1000)),
        ),
      },
    });
    expect(enabled.status).toBe(200);
    const disabled = await requestJson(app, "/api/me/two-factor/disable", {
      method: "POST",
      headers: { cookie: session },
      body: {
        code: await totpCodeForStep(
          setupBody.secret,
          totpStepAt(Math.floor(Date.now() / 1000)),
        ),
      },
    });
    expect(disabled.status).toBe(204);
    expect(dependencies.state.auditLogs.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(["two_factor.enable"]),
    );
  });

  it("accepts a recovery code when disabling two-factor authentication", async () => {
    const dependencies = await setup(false, false, true);
    const app = createWorkerApp(dependencies as never);
    const session = cookieFrom(await passwordLogin(app));
    const setupResponse = await requestJson(app, "/api/me/two-factor/setup", {
      method: "POST",
      headers: { cookie: session },
    });
    const setupBody = await setupResponse.json<{
      secret: string;
      recoveryCodes: string[];
    }>();
    const enabled = await requestJson(app, "/api/me/two-factor/enable", {
      method: "POST",
      headers: { cookie: session },
      body: { code: await totpAt(setupBody.secret, Date.now()) },
    });
    expect(enabled.status).toBe(200);
    const disabled = await requestJson(app, "/api/me/two-factor/disable", {
      method: "POST",
      headers: { cookie: session },
      body: { code: setupBody.recoveryCodes[0]?.toUpperCase() },
    });
    expect(disabled.status).toBe(204);
  });

  it("locks disable attempts after five wrong codes and accepts the correct code after expiry", async () => {
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const dependencies = await setup(false, false, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    const session = cookieFrom(await passwordLogin(app));
    const setupResponse = await requestJson(app, "/api/me/two-factor/setup", {
      method: "POST",
      headers: { cookie: session },
    });
    const setupBody = await setupResponse.json<{ secret: string }>();
    const enable = await requestJson(app, "/api/me/two-factor/enable", {
      method: "POST",
      headers: { cookie: session },
      body: { code: await totpAt(setupBody.secret, clock.ms) },
    });
    expect(enable.status).toBe(200);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const wrong = await requestJson(app, "/api/me/two-factor/disable", {
        method: "POST",
        headers: { cookie: session },
        body: { code: "000000" },
      });
      expect(wrong.status, `wrong disable code ${attempt}`).toBe(400);
    }
    expect(await dependencies.twoFactor.findLockout("user-1")).toMatchObject({
      userId: "user-1",
      failedAttempts: 5,
    });
    const locked = await requestJson(app, "/api/me/two-factor/disable", {
      method: "POST",
      headers: { cookie: session },
      body: { code: await totpAt(setupBody.secret, clock.ms) },
    });
    expect(locked.status).toBe(429);
    const status = await requestJson(app, "/api/me/two-factor", {
      headers: { cookie: session },
    });
    await expect(status.json()).resolves.toMatchObject({ enabled: true });

    clock.ms += 15 * minuteMs;
    const disabled = await requestJson(app, "/api/me/two-factor/disable", {
      method: "POST",
      headers: { cookie: session },
      body: { code: await totpAt(setupBody.secret, clock.ms) },
    });
    expect(disabled.status).toBe(204);
    expect(await dependencies.twoFactor.findLockout("user-1")).toEqual({
      userId: "user-1",
      failedAttempts: 0,
      lockedUntil: null,
    });
  });

  it("locks enrollment confirmation after five wrong codes and accepts the correct code after expiry", async () => {
    const startMs = Date.parse("2026-01-01T00:00:00.000Z");
    const clock = { ms: startMs };
    const dependencies = await setup(false, false, true);
    dependencies.clock.now = () => new Date(clock.ms).toISOString();
    const app = createWorkerApp(dependencies as never);
    const session = cookieFrom(await passwordLogin(app));
    const setupResponse = await requestJson(app, "/api/me/two-factor/setup", {
      method: "POST",
      headers: { cookie: session },
    });
    const setupBody = await setupResponse.json<{ secret: string }>();

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const wrong = await requestJson(app, "/api/me/two-factor/enable", {
        method: "POST",
        headers: { cookie: session },
        body: { code: "000000" },
      });
      expect(wrong.status, `wrong enrollment code ${attempt}`).toBe(400);
    }
    expect(await dependencies.twoFactor.findLockout("user-1")).toMatchObject({
      userId: "user-1",
      failedAttempts: 5,
    });
    const locked = await requestJson(app, "/api/me/two-factor/enable", {
      method: "POST",
      headers: { cookie: session },
      body: { code: await totpAt(setupBody.secret, clock.ms) },
    });
    expect(locked.status).toBe(429);

    clock.ms += 15 * minuteMs;
    const enabled = await requestJson(app, "/api/me/two-factor/enable", {
      method: "POST",
      headers: { cookie: session },
      body: { code: await totpAt(setupBody.secret, clock.ms) },
    });
    expect(enabled.status).toBe(200);
    expect(await dependencies.twoFactor.findLockout("user-1")).toEqual({
      userId: "user-1",
      failedAttempts: 0,
      lockedUntil: null,
    });
  });

  it("exposes tenant setting and status and rejects invalid challenge/code paths", async () => {
    const dependencies = await setup(false, false, true);
    const app = createWorkerApp(dependencies as never);
    const response = await requestJson(app, "/api/auth/two-factor/verify", {
      method: "POST",
      body: { challengeToken: "expired", code: "000000" },
    });
    expect(response.status).toBe(401);
    expect((await requestJson(app, "/api/tenant/settings")).status).toBe(401);
  });
});
