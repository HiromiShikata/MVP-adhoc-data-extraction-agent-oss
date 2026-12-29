import { describe, expect, it } from "vitest";
import { InMemoryEmailSender } from "../domain/mail/InMemoryEmailSender";
import { hashPassword } from "../domain/password/passwordHash";
import { passwordResetTokenHash } from "../domain/passwordReset/passwordResetTokenHash";
import { sessionTokenHash } from "../domain/session/sessionTokenHash";
import { createWorkerApp } from "./app";
import { createInMemoryDependencies, requestJson } from "./app.testSupport";

const oldPasswordHash = await hashPassword("old-password");

// The reset work is handed to waitUntil; tests drain `pending` before asserting on its effects.
const recordingContext = () => {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    context: {
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise);
      },
      passThroughOnException: () => {},
    },
  };
};

const postPasswordReset = (
  app: {
    fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response>;
  },
  email: string,
  context: unknown,
) =>
  app.fetch(
    new Request("https://test.invalid/api/password-resets", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    }),
    undefined,
    context,
  );

const appWith = (overrides: Record<string, unknown> = {}) => {
  const dependencies = createInMemoryDependencies() as Record<string, unknown>;
  return createWorkerApp({
    ...dependencies,
    passwordResetEnabled: false,
    publicBaseUrl: null,
    passwordResetTokens: { findByTokenHash: async () => null },
    ...overrides,
  } as never);
};

const resetRecord = async (overrides: Record<string, unknown> = {}) => ({
  id: "reset-1",
  userId: "user-1",
  tokenHash: await passwordResetTokenHash("raw-token"),
  requestedAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-01-01T01:00:00.000Z",
  usedAt: null,
  ...overrides,
});

const tokenRepository = (
  records: Awaited<ReturnType<typeof resetRecord>>[],
) => ({
  records,
  save: async (record: Awaited<ReturnType<typeof resetRecord>>) => {
    records.push(record);
  },
  findByTokenHash: async (hash: string) =>
    records.find((record) => record.tokenHash === hash) ?? null,
  latestRequestedAtForUser: async (userId: string) =>
    records.findLast((record) => record.userId === userId)?.requestedAt ?? null,
  invalidateUnusedForUser: async (userId: string, usedAt: string) => {
    for (const record of records)
      if (record.userId === userId && record.usedAt === null)
        record.usedAt = usedAt;
  },
  markUsed: async (id: string, usedAt: string) => {
    const record = records.find((item) => item.id === id);
    if (!record || record.usedAt !== null) return false;
    record.usedAt = usedAt;
    return true;
  },
});

describe("password reset worker routes", () => {
  it("AC-10: reports config off by default and on only for the exact true flag", async () => {
    await expect(requestJson(appWith(), "/api/config")).resolves.toMatchObject({
      status: 200,
    });
    expect(await (await requestJson(appWith(), "/api/config")).json()).toEqual({
      passwordResetEnabled: false,
    });
    expect(
      await (
        await requestJson(
          appWith({ passwordResetEnabled: true }),
          "/api/config",
        )
      ).json(),
    ).toEqual({ passwordResetEnabled: true });
    for (const flag of [false, "false", "TRUE", "True", "1", undefined]) {
      expect(
        await (
          await requestJson(
            appWith({ passwordResetEnabled: flag }),
            "/api/config",
          )
        ).json(),
      ).toEqual({ passwordResetEnabled: false });
    }
  });

  it("AC-11: returns 404 for all three password-reset POST routes while disabled", async () => {
    for (const path of [
      "/api/password-resets",
      "/api/password-resets/check",
      "/api/password-resets/complete",
    ]) {
      const response = await requestJson(appWith(), path, {
        method: "POST",
        body: {
          email: "member@example.test",
          token: "raw-token",
          password: "new-password-12",
        },
      });
      expect(response.status, path).toBe(404);
    }
  });

  it("AC-12: accepts registered and unregistered requests identically and sends only to the registered user", async () => {
    const sent: unknown[] = [];
    const dependencies = createInMemoryDependencies() as Record<
      string,
      unknown
    >;
    const users = dependencies.users as {
      save: (user: unknown) => Promise<void>;
    };
    await users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email: "member@example.test",
      displayName: "Member",
      passwordHash: "hash",
      isSuperAdmin: false,
      suspended: false,
    });
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      emailSender: {
        send: async (message: unknown) => {
          sent.push(message);
          return { status: "sent", messageId: "message-1" };
        },
      },
    } as never);
    const recorded = recordingContext();
    const registered = await postPasswordReset(
      app,
      "member@example.test",
      recorded.context,
    );
    const unknown = await postPasswordReset(
      app,
      "unknown@example.test",
      recorded.context,
    );
    expect(registered.status).toBe(202);
    expect(unknown.status).toBe(202);
    await expect(registered.json()).resolves.toEqual({ status: "accepted" });
    await expect(unknown.json()).resolves.toEqual({ status: "accepted" });
    await Promise.all(recorded.pending);
    expect(sent).toHaveLength(1);
  });

  it("AC-12: returns not-configured when enabled without a public base URL", async () => {
    const response = await requestJson(
      appWith({ passwordResetEnabled: true, publicBaseUrl: null }),
      "/api/password-resets",
      { method: "POST", body: { email: "member@example.test" } },
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: "PASSWORD_RESET_NOT_CONFIGURED" },
    });
  });

  it("AC-12: records one request audit entry for each registered, unknown, suspended, and SSO-only request", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email: "member@example.test",
      displayName: "Member",
      passwordHash: "hash",
      isSuperAdmin: false,
      suspended: false,
    });
    await dependencies.users.save({
      id: "suspended",
      tenantId: "tenant-1",
      email: "suspended@example.test",
      displayName: "Suspended",
      passwordHash: "hash",
      isSuperAdmin: false,
      suspended: true,
    });
    await dependencies.users.save({
      id: "sso",
      tenantId: "tenant-2",
      email: "sso@example.test",
      displayName: "Sso",
      passwordHash: "hash",
      isSuperAdmin: false,
      suspended: false,
    });
    await dependencies.identityProviders.save({
      tenantId: "tenant-2",
      issuer: "https://issuer.test",
      clientId: "client",
      clientSecretCiphertext: "cipher",
      clientSecretIv: "iv",
      enforceSso: true,
      updatedAt: "now",
    });
    const sent: unknown[] = [];
    dependencies.emailSender = {
      send: async (message: unknown) => {
        sent.push(message);
        return { status: "sent", messageId: "message-1" };
      },
    };
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      passwordResetTokens: tokenRepository([]),
    } as never);
    const recorded = recordingContext();
    for (const email of [
      "member@example.test",
      "unknown@example.test",
      "suspended@example.test",
      "sso@example.test",
    ]) {
      const response = await postPasswordReset(app, email, recorded.context);
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ status: "accepted" });
    }
    await Promise.all(recorded.pending);
    expect(sent).toHaveLength(1);
    expect(
      dependencies.state.auditLogs.filter(
        (record: { action: string }) =>
          record.action === "auth.password_reset.request",
      ),
    ).toHaveLength(4);
  });

  it("AC-13: maps usable, invalid, expired, and used check tokens to their specified responses without consuming usable tokens", async () => {
    const usable = await resetRecord();
    const expired = await resetRecord({
      id: "expired",
      tokenHash: await passwordResetTokenHash("expired-token"),
      expiresAt: "2025-12-31T23:59:59.000Z",
    });
    const used = await resetRecord({
      id: "used",
      tokenHash: await passwordResetTokenHash("used-token"),
      usedAt: "2026-01-01T00:10:00.000Z",
    });
    const repository = tokenRepository([usable, expired, used]);
    const app = appWith({
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      passwordResetTokens: repository,
    });
    expect(
      (
        await requestJson(app, "/api/password-resets/check", {
          method: "POST",
          body: { token: "raw-token" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await requestJson(app, "/api/password-resets/check", {
          method: "POST",
          body: { token: "missing-token" },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await requestJson(app, "/api/password-resets/check", {
          method: "POST",
          body: { token: "expired-token" },
        })
      ).status,
    ).toBe(410);
    expect(
      (
        await requestJson(app, "/api/password-resets/check", {
          method: "POST",
          body: { token: "used-token" },
        })
      ).status,
    ).toBe(409);
    expect(usable.usedAt).toBeNull();
  });

  it("AC-14: completes a reset and returns completed", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email: "member@example.test",
      displayName: "Member",
      passwordHash: oldPasswordHash,
      isSuperAdmin: false,
      suspended: false,
    });
    const repository = tokenRepository([await resetRecord()]);
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      passwordResetTokens: repository,
    } as never);
    const response = await requestJson(app, "/api/password-resets/complete", {
      method: "POST",
      body: { token: "raw-token", password: "new-password-12" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "completed" });
    expect(repository.records[0]?.usedAt).not.toBeNull();
    expect(
      dependencies.state.auditLogs.filter(
        (record: { action: string }) =>
          record.action === "auth.password_reset.complete",
      ),
    ).toHaveLength(1);
  });

  it("AC-14: the new password logs in and the old password does not", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email: "member@example.test",
      displayName: "Member",
      passwordHash: oldPasswordHash,
      isSuperAdmin: false,
      suspended: false,
    });
    const repository = tokenRepository([await resetRecord()]);
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      passwordResetTokens: repository,
    } as never);
    const oldCookie = "existing-session-token";
    dependencies.state.sessions.push({
      tokenHash: await sessionTokenHash(oldCookie),
      userId: "user-1",
      expiresAt: "2026-01-01T01:00:00.000Z",
    });
    const response = await requestJson(app, "/api/password-resets/complete", {
      method: "POST",
      body: { token: "raw-token", password: "new-password-12" },
    });
    expect(response.status).toBe(200);
    expect(
      (
        await requestJson(app, "/api/auth/login", {
          method: "POST",
          body: { email: "member@example.test", password: "old-password" },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await requestJson(app, "/api/auth/login", {
          method: "POST",
          body: { email: "member@example.test", password: "new-password-12" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await requestJson(app, "/api/auth/me", {
          headers: { cookie: oldCookie },
        })
      ).status,
    ).toBe(401);
  });

  it("AC-14: rejects a short password without using the token", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email: "member@example.test",
      displayName: "Member",
      passwordHash: oldPasswordHash,
      isSuperAdmin: false,
      suspended: false,
    });
    const repository = tokenRepository([await resetRecord()]);
    const response = await requestJson(
      createWorkerApp({
        ...dependencies,
        passwordResetEnabled: true,
        publicBaseUrl: "https://app.example.test",
        passwordResetTokens: repository,
      } as never),
      "/api/password-resets/complete",
      { method: "POST", body: { token: "raw-token", password: "12345678901" } },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "PASSWORD_TOO_SHORT" },
    });
    expect(repository.records[0]?.usedAt).toBeNull();
  });

  it("AC-15: excludes raw token and password from responses, audit fields, operator errors, and stored mail metadata", async () => {
    const rawToken = "sensitive-raw-token";
    const password = "sensitive-password-12";
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email: "member@example.test",
      displayName: "Member",
      passwordHash: oldPasswordHash,
      isSuperAdmin: false,
      suspended: false,
    });
    const record = await resetRecord({
      tokenHash: await passwordResetTokenHash(rawToken),
    });
    const sender = {
      sent: [] as Record<string, unknown>[],
      send: async (message: Record<string, unknown>) => {
        sender.sent.push(message);
        return { status: "sent", messageId: "id" };
      },
    };
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      passwordResetTokens: tokenRepository([record]),
      emailSender: sender,
    } as never);
    const response = await requestJson(app, "/api/password-resets/complete", {
      method: "POST",
      body: { token: rawToken, password },
    });
    expect(response.status).toBe(200);
    await requestJson(app, "/api/password-resets/check", {
      method: "POST",
      body: { token: rawToken },
    });
    await requestJson(app, "/api/password-resets/check", {
      method: "POST",
      body: { token: "missing-raw-token" },
    });
    const stored = JSON.stringify({
      response: await response.json(),
      audits: dependencies.state.auditLogs,
      errors: await dependencies.operatorErrorRecords.findUnsummarized(),
      mailMetadata: sender.sent.map(
        ({ textBody: _textBody, subject: _subject, ...metadata }) => metadata,
      ),
    });
    expect(stored).not.toContain(rawToken);
    expect(stored).not.toContain(password);
  });

  it("AC-16: pins suspended login as INVALID_CREDENTIALS", async () => {
    const dependencies = createInMemoryDependencies() as Record<
      string,
      unknown
    >;
    await (
      dependencies.users as { save: (user: unknown) => Promise<void> }
    ).save({
      id: "suspended",
      tenantId: "tenant-1",
      email: "suspended@example.test",
      displayName: "Suspended",
      passwordHash: "not-a-valid-hash",
      isSuperAdmin: false,
      suspended: true,
    });
    const response = await requestJson(
      createWorkerApp(dependencies as never),
      "/api/auth/login",
      {
        method: "POST",
        body: { email: "suspended@example.test", password: "any-password" },
      },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "INVALID_CREDENTIALS" },
    });
  });

  it("AC-18: hands the reset mail to the request execution context so the send is not dropped after the response", async () => {
    const dependencies = createInMemoryDependencies();
    const email = "member@example.test";
    await dependencies.users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email,
      displayName: "Member",
      passwordHash: oldPasswordHash,
      isSuperAdmin: false,
      suspended: false,
    });
    const sender = new InMemoryEmailSender();
    dependencies.emailSender = sender;
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      passwordResetTokens: tokenRepository([]),
    } as never);
    const pending: Promise<unknown>[] = [];
    const executionContext = {
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise);
      },
      passThroughOnException: () => {},
    };

    const response = await app.fetch(
      new Request("http://app.example.test/api/password-resets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      }),
      undefined,
      executionContext,
    );

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "accepted" });
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]?.to).toBe(email);
  });

  it("AC-12: returns the registered-address response before the reset mail is sent", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      id: "user-1",
      tenantId: "tenant-1",
      email: "member@example.test",
      displayName: "Member",
      passwordHash: "hash",
      isSuperAdmin: false,
      suspended: false,
    });
    let releaseSend: () => void = () => {};
    const sendGate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    let sendFinished = false;
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      passwordResetTokens: tokenRepository([]),
      emailSender: {
        send: async () => {
          await sendGate;
          sendFinished = true;
          return { status: "sent", messageId: "message-1" };
        },
      },
    } as never);
    const recorded = recordingContext();

    const response = await postPasswordReset(
      app,
      "member@example.test",
      recorded.context,
    );

    expect(response.status).toBe(202);
    expect(sendFinished).toBe(false);
    releaseSend();
    await Promise.all(recorded.pending);
    expect(sendFinished).toBe(true);
  });

  it("AC-12: defers the unregistered-address work until after the response so timing does not reveal the match", async () => {
    const dependencies = createInMemoryDependencies();
    const sender = new InMemoryEmailSender();
    const app = createWorkerApp({
      ...dependencies,
      passwordResetEnabled: true,
      publicBaseUrl: "https://app.example.test",
      emailSender: sender,
    } as never);
    const pending: Promise<unknown>[] = [];
    const executionContext = {
      waitUntil: (promise: Promise<unknown>) => {
        pending.push(promise);
      },
      passThroughOnException: () => {},
    };

    const response = await app.fetch(
      new Request("http://app.example.test/api/password-resets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "unknown@example.test" }),
      }),
      undefined,
      executionContext,
    );

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "accepted" });
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
    expect(sender.sent).toHaveLength(0);
  });
});
