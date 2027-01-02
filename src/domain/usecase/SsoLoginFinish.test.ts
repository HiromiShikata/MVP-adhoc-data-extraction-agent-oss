import { describe, expect, it } from "vitest";
import { sessionTokenHash } from "../session/sessionTokenHash";
import type { SecretCipherPort } from "./adapter-interface/crypto/SecretCipherPort";
import type { OidcProviderPort } from "./adapter-interface/oidc/OidcProviderPort";
import type {
  AuditLogRecord,
  AuditLogRepository,
} from "./adapter-interface/repository/AuditLogRepository";
import type { SessionRepository } from "./adapter-interface/repository/SessionRepository";
import type {
  SsoLoginAttemptRecord,
  SsoLoginAttemptRepository,
} from "./adapter-interface/repository/SsoLoginAttemptRepository";
import type {
  TenantIdentityProviderRecord,
  TenantIdentityProviderRepository,
} from "./adapter-interface/repository/TenantIdentityProviderRepository";
import type {
  UserRecord,
  UserRepository,
} from "./adapter-interface/repository/UserRepository";
import { finishSsoLogin } from "./SsoLoginFinish";

const hash = async (value: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
class Attempts implements SsoLoginAttemptRepository {
  constructor(readonly records: SsoLoginAttemptRecord[]) {}
  async save(record: SsoLoginAttemptRecord) {
    this.records.push(record);
  }
  async findByStateHash(key: string) {
    return this.records.find((record) => record.stateHash === key) ?? null;
  }
  async deleteByStateHash(key: string) {
    const index = this.records.findIndex((record) => record.stateHash === key);
    if (index >= 0) this.records.splice(index, 1);
  }
}
class Providers implements TenantIdentityProviderRepository {
  constructor(readonly record: TenantIdentityProviderRecord | null) {}
  async findByTenantId() {
    return this.record;
  }
  async save() {}
}
class Users implements UserRepository {
  constructor(
    readonly user: UserRecord | null,
    readonly otherUsers: UserRecord[] = [],
  ) {}
  saved: UserRecord[] = [];
  private allUsers(): UserRecord[] {
    return this.user ? [this.user, ...this.otherUsers] : this.otherUsers;
  }
  async findByEmail(email: string) {
    return this.user?.email === email ? this.user : null;
  }
  async listByEmailIgnoringCase(email: string) {
    return this.allUsers().filter(
      (user) => user.email.toLowerCase() === email.toLowerCase(),
    );
  }
  async listByTenantEmailIgnoringCase(tenantId: string, email: string) {
    return this.allUsers().filter(
      (user) =>
        user.tenantId === tenantId &&
        user.email.toLowerCase() === email.toLowerCase(),
    );
  }
  async findById(id: string) {
    return this.allUsers().find((user) => user.id === id) ?? this.user;
  }
  async save(user: UserRecord) {
    this.saved.push(user);
  }
}
class Sessions implements SessionRepository {
  saved: { tokenHash: string; userId: string; expiresAt: string }[] = [];
  async save(tokenHash: string, userId: string, expiresAt: string) {
    this.saved.push({ tokenHash, userId, expiresAt });
  }
  async findUserIdByTokenHash() {
    return null;
  }
}
class Audit implements AuditLogRepository {
  records: AuditLogRecord[] = [];
  async save(record: AuditLogRecord) {
    this.records.push(record);
  }
}
const provider: TenantIdentityProviderRecord = {
  tenantId: "tenant-1",
  issuer: "https://issuer.example",
  clientId: "client-1",
  clientSecretCiphertext: "cipher",
  clientSecretIv: "iv",
  enforceSso: false,
  updatedAt: "now",
};
const attemptFor = async (
  state = "state-1",
  expiresAt = "2026-01-01T00:10:00.000Z",
): Promise<SsoLoginAttemptRecord> => ({
  stateHash: await hash(state),
  tenantId: "tenant-1",
  nonce: "nonce-1",
  codeVerifier: "verifier",
  bindingHash: await hash("binding-1"),
  expiresAt,
});
const baseOidc: OidcProviderPort = {
  discover: async () => ({
    issuer: provider.issuer,
    authorizationEndpoint: "https://issuer.example/auth",
    tokenEndpoint: "https://issuer.example/token",
    jwksUri: "https://issuer.example/jwks",
  }),
  fetchJwks: async () => ({ keys: [] }),
  exchangeAuthorizationCode: async () => ({ idToken: "token" }),
};
const cipher: SecretCipherPort = {
  encrypt: async () => ({ ciphertext: "c", iv: "i" }),
  decrypt: async () => "plain-secret",
};
const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const encodeJson = (value: unknown): string =>
  base64Url(new TextEncoder().encode(JSON.stringify(value)));
const signingKeys = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const jwks = {
  keys: [
    {
      ...(await crypto.subtle.exportKey("jwk", signingKeys.publicKey)),
      kid: "kid-1",
      alg: "RS256",
      use: "sig",
    },
  ],
};
const signIdToken = async (claims: Record<string, unknown>) => {
  const signingInput = `${encodeJson({ alg: "RS256", kid: "kid-1", typ: "JWT" })}.${encodeJson(claims)}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    signingKeys.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
};
const signedOidc = async (email: string): Promise<OidcProviderPort> => {
  const idToken = await signIdToken({
    iss: provider.issuer,
    aud: provider.clientId,
    nonce: "nonce-1",
    exp: 200,
    email,
    email_verified: true,
  });
  return {
    ...baseOidc,
    fetchJwks: async () => jwks,
    exchangeAuthorizationCode: async () => ({ idToken }),
  };
};
const callbackInput = (
  state: string,
  bindingToken: string | null = "binding-1",
) => ({
  state,
  code: "code",
  redirectUri: "https://app.example/callback",
  nowIso: "2026-01-01T00:00:00.000Z",
  nowEpochSeconds: 100,
  bindingToken,
});
const member: UserRecord = {
  id: "user-1",
  tenantId: "tenant-1",
  email: "member@example.com",
  displayName: "Member",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};
describe("finishSsoLogin", () => {
  it("returns unknown_state without audit when the state is not found", async () => {
    const audit = new Audit();
    await expect(
      finishSsoLogin(
        {
          identityProviders: new Providers(provider),
          attempts: new Attempts([]),
          oidc: baseOidc,
          cipher,
          users: new Users(null),
          sessions: new Sessions(),
          audit,
        },
        {
          state: "missing",
          code: "code",
          redirectUri: "https://app.example/callback",
          nowIso: "2026-01-01T00:00:00.000Z",
          nowEpochSeconds: 100,
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "unknown_state" });
    expect(audit.records).toEqual([]);
  });
  it("deletes a found attempt on every failure and records the failure reason", async () => {
    const cases = [
      {
        name: "expired",
        attempt: await attemptFor("state-1", "2025-12-31T23:59:59.000Z"),
        provider: provider,
        decrypt: "plain-secret",
        exchange: { idToken: "token" },
        reason: "expired_state",
      },
      {
        name: "not configured",
        attempt: await attemptFor("state-2"),
        provider: null,
        decrypt: "plain-secret",
        exchange: { idToken: "token" },
        reason: "sso_not_configured",
      },
      {
        name: "decrypt failed",
        attempt: await attemptFor("state-3"),
        provider,
        decrypt: null,
        exchange: { idToken: "token" },
        reason: "secret_decrypt_failed",
      },
      {
        name: "exchange failed",
        attempt: await attemptFor("state-4"),
        provider,
        decrypt: "plain-secret",
        exchange: null,
        reason: "token_exchange_failed",
      },
    ] as const;
    for (const testCase of cases) {
      const attempts = new Attempts([testCase.attempt]);
      const audit = new Audit();
      const oidc: OidcProviderPort = {
        ...baseOidc,
        exchangeAuthorizationCode: async () => testCase.exchange,
      };
      const deps = {
        identityProviders: new Providers(testCase.provider),
        attempts,
        oidc,
        cipher: { ...cipher, decrypt: async () => testCase.decrypt },
        users: new Users(null),
        sessions: new Sessions(),
        audit,
      };
      await expect(
        finishSsoLogin(deps, {
          state:
            testCase.name === "expired"
              ? "state-1"
              : testCase.name === "not configured"
                ? "state-2"
                : testCase.name === "decrypt failed"
                  ? "state-3"
                  : "state-4",
          code: "code",
          bindingToken: "binding-1",
          redirectUri: "https://app.example/callback",
          nowIso: "2026-01-01T00:00:00.000Z",
          nowEpochSeconds: 100,
        }),
      ).resolves.toEqual({ ok: false, reason: testCase.reason });
      expect(attempts.records).toEqual([]);
      expect(audit.records[0]?.detail).toBe(testCase.reason);
    }
  });
  it("refuses a valid SSO sign-in of an email with no invited user, and creates neither a user nor a session", async () => {
    const users = new Users(null);
    const sessions = new Sessions();
    await expect(
      finishSsoLogin(
        {
          identityProviders: new Providers(provider),
          attempts: new Attempts([await attemptFor("uninvited-state")]),
          oidc: await signedOidc("stranger@example.com"),
          cipher,
          users,
          sessions,
          audit: new Audit(),
        },
        callbackInput("uninvited-state"),
      ),
    ).resolves.toEqual({ ok: false, reason: "user_not_invited" });
    expect(users.saved).toEqual([]);
    expect(sessions.saved).toEqual([]);
  });
  it("refuses a valid SSO sign-in of a suspended invited user with user_suspended and stores no session", async () => {
    const sessions = new Sessions();
    await expect(
      finishSsoLogin(
        {
          identityProviders: new Providers(provider),
          attempts: new Attempts([await attemptFor("suspended-state")]),
          oidc: await signedOidc("member@example.com"),
          cipher,
          users: new Users({ ...member, suspended: true }),
          sessions,
          audit: new Audit(),
        },
        callbackInput("suspended-state"),
      ),
    ).resolves.toEqual({ ok: false, reason: "user_suspended" });
    expect(sessions.saved).toEqual([]);
  });
  it("stores a hashed twelve-hour session and audits successful login", async () => {
    const state = "success-state";
    const sessions = new Sessions();
    const audit = new Audit();
    const result = await finishSsoLogin(
      {
        identityProviders: new Providers(provider),
        attempts: new Attempts([await attemptFor(state)]),
        oidc: await signedOidc("member@example.com"),
        cipher,
        users: new Users(member),
        sessions,
        audit,
      },
      callbackInput(state),
    );
    if (!result.ok) throw new Error(`expected success, got ${result.reason}`);
    expect(result.userId).toBe("user-1");
    expect(sessions.saved).toHaveLength(1);
    expect(sessions.saved[0]).toEqual({
      tokenHash: await sessionTokenHash(result.sessionToken),
      userId: "user-1",
      expiresAt: "2026-01-01T12:00:00.000Z",
    });
    expect(audit.records).toHaveLength(1);
    expect(audit.records[0]).toMatchObject({
      tenantId: "tenant-1",
      userId: "user-1",
      action: "sso.login.success",
    });
    expect(JSON.stringify(audit.records)).not.toContain("plain-secret");
  });
  it("refuses a callback whose binding token does not match the attempt, and stores no session", async () => {
    for (const bindingToken of [null, "attacker-binding"]) {
      const state = `binding-case-${bindingToken ?? "none"}`;
      const sessions = new Sessions();
      const audit = new Audit();
      let exchanged = false;
      const oidc: OidcProviderPort = {
        ...(await signedOidc("member@example.com")),
        exchangeAuthorizationCode: async () => {
          exchanged = true;
          return { idToken: "token" };
        },
      };
      const result = await finishSsoLogin(
        {
          identityProviders: new Providers(provider),
          attempts: new Attempts([await attemptFor(state)]),
          oidc,
          cipher,
          users: new Users(member),
          sessions,
          audit,
        },
        callbackInput(state, bindingToken),
      );
      expect(result).toEqual({ ok: false, reason: "binding_mismatch" });
      expect(exchanged).toBe(false);
      expect(sessions.saved).toHaveLength(0);
      expect(audit.records).toHaveLength(1);
      expect(audit.records[0]).toMatchObject({
        action: "sso.login.failure",
        detail: "binding_mismatch",
      });
    }
  });
  it("signs in an invited user whose stored email has capital letters that the identity provider also returns", async () => {
    const state = "mixed-case-stored-state";
    const sessions = new Sessions();
    const users = new Users({ ...member, email: "Taro.Example@example.com" });
    const result = await finishSsoLogin(
      {
        identityProviders: new Providers(provider),
        attempts: new Attempts([await attemptFor(state)]),
        oidc: await signedOidc("Taro.Example@example.com"),
        cipher,
        users,
        sessions,
        audit: new Audit(),
      },
      callbackInput(state),
    );
    if (!result.ok) throw new Error(`expected success, got ${result.reason}`);
    expect(result.userId).toBe("user-1");
    expect(users.saved).toEqual([]);
    expect(sessions.saved).toHaveLength(1);
    expect(sessions.saved[0]?.userId).toBe("user-1");
  });
  it("signs in an invited user whose lowercase stored email matches an identity provider email in uppercase", async () => {
    const state = "uppercase-token-state";
    const sessions = new Sessions();
    const users = new Users({ ...member, email: "taro.example@example.com" });
    const result = await finishSsoLogin(
      {
        identityProviders: new Providers(provider),
        attempts: new Attempts([await attemptFor(state)]),
        oidc: await signedOidc("TARO.EXAMPLE@example.com"),
        cipher,
        users,
        sessions,
        audit: new Audit(),
      },
      callbackInput(state),
    );
    if (!result.ok) throw new Error(`expected success, got ${result.reason}`);
    expect(result.userId).toBe("user-1");
    expect(users.saved).toEqual([]);
    expect(sessions.saved).toHaveLength(1);
    expect(sessions.saved[0]?.userId).toBe("user-1");
  });
  it("matches the invited user only within the attempt's tenant when two tenants hold the same email in different letter case", async () => {
    const tenantAUser: UserRecord = {
      ...member,
      id: "user-a",
      tenantId: "tenant-a",
      email: "taro@example.com",
    };
    const tenantBUser: UserRecord = {
      ...member,
      id: "user-b",
      tenantId: "tenant-b",
      email: "Taro@example.com",
    };
    const cases = [
      { tenantId: "tenant-a", expectedUserId: "user-a" },
      { tenantId: "tenant-b", expectedUserId: "user-b" },
    ];
    for (const testCase of cases) {
      const state = `tenant-scoped-${testCase.tenantId}`;
      const sessions = new Sessions();
      const result = await finishSsoLogin(
        {
          identityProviders: new Providers({
            ...provider,
            tenantId: testCase.tenantId,
          }),
          attempts: new Attempts([
            {
              ...(await attemptFor(state)),
              tenantId: testCase.tenantId,
            },
          ]),
          oidc: await signedOidc("taro@example.com"),
          cipher,
          users: new Users(tenantAUser, [tenantBUser]),
          sessions,
          audit: new Audit(),
        },
        callbackInput(state),
      );
      if (!result.ok)
        throw new Error(
          `${testCase.tenantId}: expected success, got ${result.reason}`,
        );
      expect(result.userId).toBe(testCase.expectedUserId);
      expect(sessions.saved).toHaveLength(1);
      expect(sessions.saved[0]?.userId).toBe(testCase.expectedUserId);
    }
  });
});
