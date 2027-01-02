import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WebCryptoTotpSecretCipher } from "../adapter/crypto/WebCryptoTotpSecretCipher";
import { D1TwoFactorRepository } from "../adapter/repository/D1TwoFactorRepository";
import { productionPasswordHasher } from "../domain/password/passwordHash";
import { rfc6238TestSecretBase32 } from "../domain/totp/rfc6238TestSecret.testSupport";
import worker from "./index";

const flagName = "TWO_FACTOR_ENABLED";
const encryptionKeyBase64 = btoa(String.fromCharCode(...new Uint8Array(32)));
const unknownPath = "/api/no-such-route-for-feature-flag-check";
const databaseTestTimeoutMs = 60_000;

const flagOffCases: { name: string; flag: string | undefined }[] = [
  { name: "absent", flag: undefined },
  { name: "empty", flag: "" },
  { name: "false", flag: "false" },
];

const flagOnCases: { name: string; flag: string | undefined }[] = [
  { name: "true", flag: "true" },
];

const twoFactorRoutes: {
  name: string;
  method: string;
  path: string;
  body?: unknown;
}[] = [
  { name: "status", method: "GET", path: "/api/me/two-factor" },
  { name: "setup", method: "POST", path: "/api/me/two-factor/setup" },
  {
    name: "enable",
    method: "POST",
    path: "/api/me/two-factor/enable",
    body: { code: "000000" },
  },
  {
    name: "disable",
    method: "POST",
    path: "/api/me/two-factor/disable",
    body: { code: "000000" },
  },
  {
    name: "verify",
    method: "POST",
    path: "/api/auth/two-factor/verify",
    body: { challengeToken: "unknown-challenge", code: "000000" },
  },
];

const migrateAndSeed = async (database: D1Database) => {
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
    await database.exec(migration);
  }
  await database
    .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
    .bind("tenant-1", "Tenant", "2026-01-01T00:00:00.000Z")
    .run();
  for (const [id, email] of [
    ["user-plain", "plain@example.invalid"],
    ["user-enrolled", "enrolled@example.invalid"],
  ] as const) {
    await database
      .prepare(
        "INSERT INTO users (id, tenant_id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        id,
        "tenant-1",
        email,
        id,
        await productionPasswordHasher.hashPassword("password"),
        "2026-01-01T00:00:00.000Z",
      )
      .run();
  }
  await new D1TwoFactorRepository(database).saveSecret({
    userId: "user-enrolled",
    encryptedSecret: await new WebCryptoTotpSecretCipher(
      encryptionKeyBase64,
    ).encrypt(rfc6238TestSecretBase32),
    enabledAt: "2026-01-01T00:00:00.000Z",
    lastUsedStep: null,
  });
};

const withSeededDatabase = async (
  run: (database: D1Database) => Promise<void>,
) => {
  const { getPlatformProxy } = await import("wrangler");
  const directory = await mkdtemp(join(tmpdir(), "worker-feature-flag-"));
  const configPath = join(directory, "wrangler.toml");
  await writeFile(
    configPath,
    [
      'name = "worker-feature-flag-test"',
      'compatibility_date = "2026-12-01"',
      "[[d1_databases]]",
      'binding = "DB"',
      'database_name = "worker-feature-flag-test"',
      'database_id = "00000000-0000-0000-0000-000000000000"',
    ].join("\n"),
  );
  const platform = await getPlatformProxy({
    configPath,
    persist: false,
    remoteBindings: false,
  });
  try {
    await migrateAndSeed(platform.env.DB);
    await run(platform.env.DB);
  } finally {
    await platform.dispose();
    await rm(directory, { recursive: true, force: true });
  }
};

const environmentWith = (database: D1Database, flag: string | undefined) => ({
  DB: database,
  AI: { run: async () => ({}) },
  FILES: {},
  TOTP_ENCRYPTION_KEY: encryptionKeyBase64,
  ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT: "true",
  ...(flag === undefined ? {} : { [flagName]: flag }),
});

const send = (
  environment: ReturnType<typeof environmentWith>,
  path: string,
  options: { method?: string; body?: unknown } = {},
) =>
  worker.fetch(
    new Request(`https://test.invalid${path}`, {
      method: options.method ?? "GET",
      headers:
        options.body === undefined
          ? {}
          : { "content-type": "application/json" },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    environment as never,
  );

const describeResponse = async (response: Response) => ({
  status: response.status,
  contentType: response.headers.get("content-type"),
  text: await response.text(),
});

const login = (
  environment: ReturnType<typeof environmentWith>,
  email: string,
) =>
  send(environment, "/api/auth/login", {
    method: "POST",
    body: { email, password: "password" },
  });

describe("two-factor feature flag OFF", () => {
  it(
    "answers every two-factor endpoint exactly as an unknown path does, for each flag value that resolves to OFF",
    async () => {
      await withSeededDatabase(async (database) => {
        for (const flagCase of flagOffCases) {
          const environment = environmentWith(database, flagCase.flag);
          for (const route of twoFactorRoutes) {
            const actual = await describeResponse(
              await send(environment, route.path, route),
            );
            const expected = await describeResponse(
              await send(environment, unknownPath, route),
            );
            expect({
              flag: flagCase.name,
              route: route.name,
              ...actual,
            }).toEqual({ flag: flagCase.name, route: route.name, ...expected });
          }
        }
      });
    },
    databaseTestTimeoutMs,
  );

  it(
    "logs an enrolled user in with a session cookie and no challenge, the same as a user without two-factor, for each flag value that resolves to OFF",
    async () => {
      await withSeededDatabase(async (database) => {
        for (const flagCase of flagOffCases) {
          const environment = environmentWith(database, flagCase.flag);
          const plainResponse = await login(
            environment,
            "plain@example.invalid",
          );
          const enrolledResponse = await login(
            environment,
            "enrolled@example.invalid",
          );
          expect({
            flag: flagCase.name,
            status: enrolledResponse.status,
          }).toEqual({ flag: flagCase.name, status: plainResponse.status });
          expect({
            flag: flagCase.name,
            setCookie: enrolledResponse.headers.get("set-cookie") !== null,
          }).toEqual({ flag: flagCase.name, setCookie: true });
          const plainBody = (await plainResponse.json()) as Record<
            string,
            unknown
          >;
          const enrolledBody = (await enrolledResponse.json()) as Record<
            string,
            unknown
          >;
          expect({
            flag: flagCase.name,
            keys: Object.keys(enrolledBody).sort(),
          }).toEqual({
            flag: flagCase.name,
            keys: Object.keys(plainBody).sort(),
          });
          expect(enrolledBody).not.toHaveProperty("twoFactor");
        }
      });
    },
    databaseTestTimeoutMs,
  );
});

describe("two-factor feature flag ON", () => {
  it(
    "keeps the challenge response for an enrolled user and serves the two-factor endpoints, for each flag value that resolves to ON",
    async () => {
      await withSeededDatabase(async (database) => {
        for (const flagCase of flagOnCases) {
          const environment = environmentWith(database, flagCase.flag);
          const enrolledResponse = await login(
            environment,
            "enrolled@example.invalid",
          );
          expect({
            flag: flagCase.name,
            status: enrolledResponse.status,
          }).toEqual({ flag: flagCase.name, status: 200 });
          const enrolledBody = (await enrolledResponse.json()) as {
            twoFactor?: { challengeToken?: unknown };
          };
          expect({
            flag: flagCase.name,
            hasChallengeToken:
              typeof enrolledBody.twoFactor?.challengeToken === "string",
          }).toEqual({ flag: flagCase.name, hasChallengeToken: true });
          for (const route of twoFactorRoutes) {
            const actual = await describeResponse(
              await send(environment, route.path, route),
            );
            const unknown = await describeResponse(
              await send(environment, unknownPath, route),
            );
            expect({
              flag: flagCase.name,
              route: route.name,
              served: actual,
            }).not.toEqual({
              flag: flagCase.name,
              route: route.name,
              served: unknown,
            });
          }
        }
      });
    },
    databaseTestTimeoutMs,
  );
});
