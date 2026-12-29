import { afterEach, describe, expect, it, vi } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import { createInMemoryDependencies, requestJson } from "./app.testSupport";

type Limiter = {
  limit(input: { key: string }): Promise<{ success: boolean }>;
};

const tenant = {
  id: "rate-limit-unavailable-tenant",
  name: "Rate limit unavailable tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const user = {
  id: "rate-limit-unavailable-user",
  tenantId: tenant.id,
  email: "rate-limit-user@example.invalid",
  displayName: "Rate limit user",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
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

const withLocalDevelopmentFlag = (
  dependencies: Awaited<ReturnType<typeof prepare>>,
  allowUnlimitedEntryForLocalDevelopment: boolean,
) => Object.assign(dependencies, { allowUnlimitedEntryForLocalDevelopment });

const withEntryRateLimit = (
  dependencies: Awaited<ReturnType<typeof prepare>>,
  entryRateLimit: { ipAndEmail: Limiter; ip: Limiter },
) => Object.assign(dependencies, { entryRateLimit });

const allowsEverything = (): Limiter => ({
  limit: async () => ({ success: true }),
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("entry rate limit unavailable", () => {
  it.each([
    { method: "POST" as const, name: "login", path: "/api/auth/login" },
    {
      method: "GET" as const,
      name: "invitation lookup",
      path: "/api/invitations/unknown-token",
    },
    {
      method: "POST" as const,
      name: "invitation acceptance",
      path: "/api/invitations/unknown-token/accept",
    },
  ])(
    "refuses $name before checking credentials or tokens when bindings are missing",
    async ({ method, path }) => {
      const dependencies = withLocalDevelopmentFlag(await prepare(), false);
      const verifyPassword = vi.spyOn(
        dependencies.passwordHasher,
        "verifyPassword",
      );
      const findByTokenHash = vi.spyOn(
        dependencies.accountInvitations,
        "findByTokenHash",
      );
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {
        return;
      });
      const response = await requestJson(createWorkerApp(dependencies), path, {
        method,
        body: method === "POST" ? { password: "correct-password" } : undefined,
      });

      expect(response.status).toBe(503);
      expect(
        await response.json<{ error: { code: string; message: string } }>(),
      ).toEqual({
        error: {
          code: "RATE_LIMIT_UNAVAILABLE",
          message: expect.any(String),
        },
      });
      expect(verifyPassword).toHaveBeenCalledTimes(0);
      expect(findByTokenHash).toHaveBeenCalledTimes(0);
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining("entry rate limit"),
      );
    },
  );

  it("allows local development without bindings", async () => {
    const dependencies = withLocalDevelopmentFlag(await prepare(), true);
    const consoleError = vi.spyOn(console, "error");

    const loginResponse = await login(dependencies);
    const invitationResponse = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations/unknown-token",
    );

    expect(loginResponse.status).toBe(200);
    expect(invitationResponse.status).toBe(404);
    expect(consoleError).not.toHaveBeenCalledWith(
      expect.stringContaining("entry rate limit"),
    );
  });

  it("allows entries when bindings are present even if local development is disabled", async () => {
    const dependencies = withEntryRateLimit(
      withLocalDevelopmentFlag(await prepare(), false),
      { ipAndEmail: allowsEverything(), ip: allowsEverything() },
    );

    const response = await login(dependencies);

    expect(response.status).toBe(200);
  });
});
