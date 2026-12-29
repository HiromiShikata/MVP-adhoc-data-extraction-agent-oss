import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import { createInMemoryDependencies, requestJson } from "./app.testSupport";

type Limiter = {
  limit(input: { key: string }): Promise<{ success: boolean }>;
};
type EntryRateLimit = { ipAndEmail: Limiter; ip: Limiter };

const tenant = {
  id: "rate-limit-tenant",
  name: "Rate limit tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const user = {
  id: "rate-limit-user",
  tenantId: tenant.id,
  email: "rate-user@example.invalid",
  displayName: "Rate user",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};

const createLimiter = (allowedCalls: number): Limiter & { keys: string[] } => {
  const calls = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    limit: async ({ key }) => {
      keys.push(key);
      const count = (calls.get(key) ?? 0) + 1;
      calls.set(key, count);
      return { success: count <= allowedCalls };
    },
  };
};

const prepare = async () => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({
    ...user,
    passwordHash: await testPasswordHasher.hashPassword("correct-password"),
  });
  return dependencies;
};

const withEntryRateLimit = (
  dependencies: Awaited<ReturnType<typeof prepare>>,
  entryRateLimit: EntryRateLimit,
) => Object.assign(dependencies, { entryRateLimit });

const login = (
  dependencies: Awaited<ReturnType<typeof prepare>>,
  options: { email?: string; ip?: string } = {},
) =>
  requestJson(createWorkerApp(dependencies), "/api/auth/login", {
    method: "POST",
    headers: options.ip ? { "cf-connecting-ip": options.ip } : undefined,
    body: {
      email: options.email ?? user.email,
      password: "correct-password",
    },
  });

describe("entry rate limits", () => {
  it("keeps login lookup by the stored email spelling", async () => {
    const dependencies = await prepare();
    const email = "Mixed-Case@Example.invalid";
    await dependencies.users.save({
      ...user,
      email,
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    });

    const withoutRateLimitResponse = await login(dependencies, { email });
    expect(withoutRateLimitResponse.status).toBe(200);

    const withRateLimitResponse = await login(
      withEntryRateLimit(dependencies, {
        ipAndEmail: createLimiter(100),
        ip: createLimiter(100),
      }),
      { email },
    );
    expect(withRateLimitResponse.status).toBe(200);
  });

  it("uses normalized email and IP together for login limiter keys", async () => {
    const dependencies = await prepare();
    const ipAndEmail = createLimiter(100);
    const ip = createLimiter(100);
    const appDependencies = withEntryRateLimit(dependencies, {
      ipAndEmail,
      ip,
    });

    await login(appDependencies, {
      email: "  RATE-USER@EXAMPLE.INVALID ",
      ip: "192.0.2.1",
    });
    await login(appDependencies, {
      email: "other@example.invalid",
      ip: "192.0.2.1",
    });
    await login(appDependencies, {
      email: user.email,
      ip: "192.0.2.2",
    });
    await login(appDependencies, {
      email: user.email,
      ip: "192.0.2.1",
    });

    expect(ipAndEmail.keys).toHaveLength(4);
    expect(ip.keys).toHaveLength(4);
    expect(ipAndEmail.keys[3]).toBe(ipAndEmail.keys[0]);
    expect(ipAndEmail.keys[0]).not.toBe(ipAndEmail.keys[1]);
    expect(ipAndEmail.keys[0]).not.toBe(ipAndEmail.keys[2]);
    expect(
      ip.keys.slice(0, 3).filter((key) => key.includes("192.0.2.1")),
    ).toHaveLength(2);
    expect(
      ip.keys.slice(0, 3).filter((key) => key.includes("192.0.2.2")),
    ).toHaveLength(1);
  });

  it.each([{ blocked: "ipAndEmail" as const }, { blocked: "ip" as const }])(
    "returns 429 before password verification when the $blocked limiter blocks",
    async ({ blocked }) => {
      const dependencies = await prepare();
      let verifyCalls = 0;
      dependencies.passwordHasher = {
        ...testPasswordHasher,
        verifyPassword: async (...args) => {
          verifyCalls += 1;
          return testPasswordHasher.verifyPassword(...args);
        },
      };
      const ipAndEmail = createLimiter(blocked === "ipAndEmail" ? 0 : 100);
      const ip = createLimiter(blocked === "ip" ? 0 : 100);
      const response = await login(
        withEntryRateLimit(dependencies, { ipAndEmail, ip }),
        { ip: "192.0.2.10" },
      );

      expect(response.status).toBe(429);
      expect(verifyCalls).toBe(0);
      const body = await response.json<{ error?: { code?: string } }>();
      expect(body.error?.code).toEqual(expect.any(String));
    },
  );

  it("allows ten login attempts and blocks the eleventh for the same IP and email", async () => {
    const dependencies = await prepare();
    let verifyCalls = 0;
    dependencies.passwordHasher = {
      ...testPasswordHasher,
      verifyPassword: async (...args) => {
        verifyCalls += 1;
        return testPasswordHasher.verifyPassword(...args);
      },
    };
    const ipAndEmail = createLimiter(10);
    const ip = createLimiter(60);
    const appDependencies = withEntryRateLimit(dependencies, {
      ipAndEmail,
      ip,
    });

    const responses = [];
    for (let attempt = 0; attempt < 11; attempt += 1)
      responses.push(await login(appDependencies, { ip: "192.0.2.20" }));
    const differentEmailResponse = await login(appDependencies, {
      email: "different@example.invalid",
      ip: "192.0.2.20",
    });

    expect(
      responses.slice(0, 10).every((response) => response.status !== 429),
    ).toBe(true);
    expect(responses[10]?.status).toBe(429);
    expect(differentEmailResponse.status).not.toBe(429);
    expect(verifyCalls).toBe(10);
  });

  it.each([
    { method: "GET" as const, path: "/api/invitations/blocked-token" },
    { method: "POST" as const, path: "/api/invitations/blocked-token/accept" },
  ])(
    "blocks $method invitation token entry before looking up the token",
    async ({ method, path }) => {
      const dependencies = await prepare();
      let lookupCalls = 0;
      const originalFindByTokenHash =
        dependencies.accountInvitations.findByTokenHash.bind(
          dependencies.accountInvitations,
        );
      dependencies.accountInvitations.findByTokenHash = async (...args) => {
        lookupCalls += 1;
        return originalFindByTokenHash(...args);
      };
      const ipAndEmail = createLimiter(100);
      const ip = createLimiter(0);
      const response = await requestJson(
        createWorkerApp(withEntryRateLimit(dependencies, { ipAndEmail, ip })),
        path,
        { method, headers: { "cf-connecting-ip": "192.0.2.30" } },
      );

      expect(response.status).toBe(429);
      expect(lookupCalls).toBe(0);
      const body = await response.json<{ error?: { code?: string } }>();
      expect(body.error?.code).toEqual(expect.any(String));
    },
  );
});
