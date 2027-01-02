import { WebCryptoTotpSecretCipher } from "../adapter/crypto/WebCryptoTotpSecretCipher";
import { invitationTokenHash } from "../domain/invitation/invitationTokenHash";
import { InMemoryEmailSender } from "../domain/mail/InMemoryEmailSender";
import { InMemoryOperatorErrorRecordRepository } from "../domain/operatorNotice/InMemoryOperatorErrorRecordRepository";
import type { PasswordHasher } from "../domain/password/passwordHash";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import type {
  EncryptedSecret,
  SecretCipherPort,
} from "../domain/usecase/adapter-interface/crypto/SecretCipherPort";
import type { ImportPagePort } from "../domain/usecase/adapter-interface/import/ImportPagePort";
import type { ModelPort } from "../domain/usecase/adapter-interface/model/ModelPort";
import type {
  OidcDiscoveryDocument,
  OidcJwkSet,
  OidcProviderPort,
} from "../domain/usecase/adapter-interface/oidc/OidcProviderPort";
import type {
  AccountInvitationRepository,
  InvitationRecord,
} from "../domain/usecase/adapter-interface/repository/AccountInvitationRepository";
import type { AiUsageRepository } from "../domain/usecase/adapter-interface/repository/AiUsageRepository";
import type {
  AuditLogListFilters,
  AuditLogListResult,
  AuditLogRecord,
  AuditLogRepository,
} from "../domain/usecase/adapter-interface/repository/AuditLogRepository";
import type {
  DataSourceRecord,
  DataSourceRepository,
} from "../domain/usecase/adapter-interface/repository/DataSourceRepository";
import type {
  ImportedRowRecord,
  ImportedRowRepository,
} from "../domain/usecase/adapter-interface/repository/ImportedRowRepository";
import type {
  AnswerRecord,
  QuestionRecord,
  QuestionRepository,
} from "../domain/usecase/adapter-interface/repository/QuestionRepository";
import type { SessionRepository } from "../domain/usecase/adapter-interface/repository/SessionRepository";
import type {
  SpotSupportRequestRecord,
  SpotSupportRequestRepository,
} from "../domain/usecase/adapter-interface/repository/SpotSupportRequestRepository";
import type {
  SsoLoginAttemptRecord,
  SsoLoginAttemptRepository,
} from "../domain/usecase/adapter-interface/repository/SsoLoginAttemptRepository";
import type {
  TenantIdentityProviderRecord,
  TenantIdentityProviderRepository,
} from "../domain/usecase/adapter-interface/repository/TenantIdentityProviderRepository";
import type {
  TwoFactorChallengeRecord,
  TwoFactorLockoutRecord,
  TwoFactorRepository,
  UserTotpSecretRecord,
} from "../domain/usecase/adapter-interface/repository/TwoFactorRepository";
import type {
  UserRecord,
  UserRepository,
} from "../domain/usecase/adapter-interface/repository/UserRepository";

export type TenantRecord = {
  id: string;
  name: string;
  suspended: boolean;
  monthlyAiCapUsdMicros: number;
};
export interface TenantRepository {
  save(tenant: TenantRecord): Promise<void>;
  findById(id: string): Promise<TenantRecord | null>;
  list(): Promise<TenantRecord[]>;
}
export type RoleRecord = {
  id: string;
  tenantId: string;
  name: string;
  grants: { code: string; dataSourceId: string | null }[];
};
export interface RoleRepository {
  save(role: RoleRecord): Promise<void>;
  findById(id: string): Promise<RoleRecord | null>;
  listByTenant(tenantId: string): Promise<RoleRecord[]>;
  listForUser(userId: string): Promise<RoleRecord[]>;
  assign(userId: string, roleId: string): Promise<void>;
}
export type TermRecord = {
  id: string;
  tenantId: string;
  name: string;
  definition: string;
};
export type RuleRecord = { id: string; tenantId: string; description: string };
export interface TermRepository {
  save(term: TermRecord): Promise<void>;
  listByTenant(tenantId: string): Promise<TermRecord[]>;
}
export interface RuleRepository {
  save(rule: RuleRecord): Promise<void>;
  listByTenant(tenantId: string): Promise<RuleRecord[]>;
}
export interface InvitationListRepository extends AccountInvitationRepository {
  listByTenant(tenantId: string): Promise<InvitationRecord[]>;
}
export interface QuestionListRepository extends QuestionRepository {
  listByTenant(tenantId: string): Promise<QuestionRecord[]>;
}
export interface SpotSupportListRepository
  extends SpotSupportRequestRepository {
  listByTenant(tenantId: string): Promise<SpotSupportRequestRecord[]>;
}

class MemoryDataSourceRepository implements DataSourceRepository {
  constructor(readonly records: DataSourceRecord[]) {}
  async save(record: DataSourceRecord) {
    this.records.push(record);
  }
  async findById(id: string) {
    return this.records.find((record) => record.id === id) ?? null;
  }
  async listByTenant(tenantId: string) {
    return this.records.filter((record) => record.tenantId === tenantId);
  }
}
class MemoryUserRepository implements UserRepository {
  constructor(readonly records: UserRecord[]) {}
  async findByEmail(email: string) {
    return this.records.find((record) => record.email === email) ?? null;
  }
  async listByTenantEmailIgnoringCase(tenantId: string, email: string) {
    return this.records.filter(
      (record) =>
        record.tenantId === tenantId &&
        record.email.toLowerCase() === email.toLowerCase(),
    );
  }
  async findById(id: string) {
    return this.records.find((record) => record.id === id) ?? null;
  }
  async listByTenant(tenantId: string) {
    return this.records.filter((record) => record.tenantId === tenantId);
  }
  async save(record: UserRecord) {
    const index = this.records.findIndex((item) => item.id === record.id);
    if (index === -1) this.records.push(record);
    else this.records[index] = record;
  }
}
class MemorySessionRepository implements SessionRepository {
  constructor(
    readonly records: {
      tokenHash: string;
      userId: string;
      expiresAt: string;
    }[],
    readonly now: () => string,
  ) {}
  async save(tokenHash: string, userId: string, expiresAt: string) {
    this.records.push({ tokenHash, userId, expiresAt });
  }
  async findUserIdByTokenHash(tokenHash: string) {
    return (
      this.records.find(
        (record) =>
          record.tokenHash === tokenHash &&
          Date.parse(record.expiresAt) > Date.parse(this.now()),
      )?.userId ?? null
    );
  }
  async revoke(tokenHash: string) {
    for (let index = this.records.length - 1; index >= 0; index -= 1) {
      const record = this.records[index];
      if (record && record.tokenHash === tokenHash)
        this.records.splice(index, 1);
    }
  }
}
class MemoryInvitationRepository implements InvitationListRepository {
  constructor(
    readonly records: InvitationRecord[],
    private readonly passwordHasher: Pick<PasswordHasher, "verifyPassword">,
  ) {}
  async save(record: InvitationRecord) {
    this.records.push(record);
  }
  async findByTokenHash(rawToken: string) {
    const tokenHash = await invitationTokenHash(rawToken);
    const digestMatch = this.records.find(
      (record) => record.tokenHash === tokenHash,
    );
    if (digestMatch) return digestMatch;
    const currentTimeIso = new Date().toISOString();
    for (const record of this.records) {
      if (
        record.tokenHash.startsWith("sha256:") ||
        record.usedAt !== null ||
        record.expiresAt <= currentTimeIso
      )
        continue;
      if (await this.passwordHasher.verifyPassword(rawToken, record.tokenHash))
        return record;
    }
    return null;
  }
  async markUsed(id: string, usedAtIso: string) {
    const record = this.records.find((item) => item.id === id);
    if (record) record.usedAt = usedAtIso;
  }
  async listByTenant(tenantId: string) {
    return this.records.filter((record) => record.tenantId === tenantId);
  }
}
class MemoryImportedRowRepository implements ImportedRowRepository {
  constructor(
    readonly records: {
      importId: string;
      tenantId: string;
      dataSourceId: string;
      rows: ImportedRowRecord[];
    }[],
  ) {}
  async saveImport(input: {
    importId: string;
    tenantId: string;
    dataSourceId: string;
    executedByUserId: string;
    executedAt: string;
    rows: ImportedRowRecord[];
  }) {
    this.records.push(input);
  }
  async latestImportId(tenantId: string, dataSourceId: string) {
    return (
      this.records.findLast(
        (record) =>
          record.tenantId === tenantId && record.dataSourceId === dataSourceId,
      )?.importId ?? null
    );
  }
  async previousImportId(tenantId: string, dataSourceId: string) {
    return (
      this.records
        .filter(
          (record) =>
            record.tenantId === tenantId &&
            record.dataSourceId === dataSourceId,
        )
        .at(-2)?.importId ?? null
    );
  }
  async rowsOfImport(tenantId: string, importId: string) {
    return (
      this.records.find(
        (record) =>
          record.tenantId === tenantId && record.importId === importId,
      )?.rows ?? []
    );
  }
  async rowCountOfImport(tenantId: string, importId: string) {
    return (await this.rowsOfImport(tenantId, importId)).length;
  }
}
class MemoryQuestionRepository implements QuestionListRepository {
  constructor(
    readonly questions: QuestionRecord[],
    readonly answers: AnswerRecord[],
  ) {}
  async save(record: QuestionRecord) {
    this.questions.push(record);
  }
  async saveAnswer(record: AnswerRecord) {
    this.answers.push(record);
  }
  async findAnswerByQuestionId(questionId: string) {
    return (
      this.answers.find((record) => record.questionId === questionId) ?? null
    );
  }
  async listByTenant(tenantId: string) {
    return this.questions.filter((record) => record.tenantId === tenantId);
  }
}
class MemorySpotSupportRepository implements SpotSupportListRepository {
  constructor(readonly records: SpotSupportRequestRecord[]) {}
  async save(record: SpotSupportRequestRecord) {
    const index = this.records.findIndex((item) => item.id === record.id);
    if (index === -1) this.records.push(record);
    else this.records[index] = record;
  }
  async findById(id: string) {
    return this.records.find((record) => record.id === id) ?? null;
  }
  async listByTenant(tenantId: string) {
    return this.records.filter((record) => record.tenantId === tenantId);
  }
}
class MemoryAiUsageRepository implements AiUsageRepository {
  constructor(
    readonly records: {
      tenantId: string;
      questionId: string;
      costUsdMicros: number;
      recordedAt: string;
    }[],
  ) {}
  async record(
    tenantId: string,
    questionId: string,
    costUsdMicros: number,
    recordedAt: string,
  ) {
    this.records.push({ tenantId, questionId, costUsdMicros, recordedAt });
  }
  async spentUsdMicrosThisMonth(tenantId: string, monthIso: string) {
    return this.records
      .filter(
        (record) =>
          record.tenantId === tenantId &&
          record.recordedAt.startsWith(monthIso.slice(0, 7)),
      )
      .reduce((total, record) => total + record.costUsdMicros, 0);
  }
}
class MemoryAuditLogRepository implements AuditLogRepository {
  constructor(readonly records: AuditLogRecord[]) {}
  async save(record: AuditLogRecord) {
    this.records.push({ ...record, id: record.id ?? crypto.randomUUID() });
  }
  async listByTenant(
    tenantId: string,
    filters: AuditLogListFilters = {
      from: null,
      to: null,
      actions: [],
      limit: 50,
      offset: 0,
    },
  ): Promise<AuditLogListResult> {
    const matching = this.records
      .filter((record) => {
        if (record.tenantId !== tenantId) return false;
        if (filters.from !== null && record.occurredAt < filters.from)
          return false;
        if (filters.to !== null && record.occurredAt > filters.to) return false;
        if (
          filters.actions.length > 0 &&
          !filters.actions.includes(record.action)
        )
          return false;
        return true;
      })
      .sort((left, right) => {
        const occurredAtOrder = right.occurredAt.localeCompare(left.occurredAt);
        if (occurredAtOrder !== 0) return occurredAtOrder;
        return (right.id ?? "").localeCompare(left.id ?? "");
      });
    return {
      records: matching
        .slice(filters.offset, filters.offset + filters.limit)
        .filter((record): record is AuditLogRecord & { id: string } =>
          Boolean(record.id),
        ),
      total: matching.length,
    };
  }
}
class MemoryTenantRepository implements TenantRepository {
  constructor(readonly records: TenantRecord[]) {}
  async save(record: TenantRecord) {
    this.records.push(record);
  }
  async findById(id: string) {
    return this.records.find((record) => record.id === id) ?? null;
  }
  async list() {
    return [...this.records];
  }
}
class MemoryRoleRepository implements RoleRepository {
  readonly assignments: { userId: string; roleId: string }[] = [];
  constructor(readonly records: RoleRecord[]) {}
  async save(record: RoleRecord) {
    this.records.push(record);
  }
  async findById(id: string) {
    return this.records.find((record) => record.id === id) ?? null;
  }
  async listByTenant(tenantId: string) {
    return this.records.filter((record) => record.tenantId === tenantId);
  }
  async listForUser(userId: string) {
    return this.records.filter((role) =>
      this.assignments.some(
        (assignment) =>
          assignment.userId === userId && assignment.roleId === role.id,
      ),
    );
  }
  async assign(userId: string, roleId: string) {
    this.assignments.push({ userId, roleId });
  }
}
class MemoryTermRepository implements TermRepository {
  constructor(readonly records: TermRecord[]) {}
  async save(record: TermRecord) {
    const index = this.records.findIndex(
      (item) => item.tenantId === record.tenantId && item.name === record.name,
    );
    if (index === -1) this.records.push(record);
    else this.records[index] = record;
  }
  async listByTenant(tenantId: string) {
    return this.records.filter((record) => record.tenantId === tenantId);
  }
}
class MemoryRuleRepository implements RuleRepository {
  constructor(readonly records: RuleRecord[]) {}
  async save(record: RuleRecord) {
    const index = this.records.findIndex((item) => item.id === record.id);
    if (index === -1) this.records.push(record);
    else this.records[index] = record;
  }
  async listByTenant(tenantId: string) {
    return this.records.filter((record) => record.tenantId === tenantId);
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
  readonly secrets = new Map<string, UserTotpSecretRecord>();
  readonly recoveryCodes = new Map<string, Set<string>>();
  readonly challenges = new Map<string, TwoFactorChallengeRecord>();
  findSecretByUserId = async (userId: string) => {
    return this.secrets.get(userId) ?? null;
  };
  saveSecret = async (record: UserTotpSecretRecord) => {
    this.secrets.set(record.userId, { ...record });
  };
  deleteSecret = async (userId: string) => {
    this.secrets.delete(userId);
    this.recoveryCodes.delete(userId);
  };
  replaceRecoveryCodes = async (userId: string, codeHashes: string[]) => {
    this.recoveryCodes.set(userId, new Set(codeHashes));
  };
  consumeRecoveryCode = async (userId: string, codeHash: string) => {
    const codes = this.recoveryCodes.get(userId);
    if (!codes?.has(codeHash)) return false;
    codes.delete(codeHash);
    return true;
  };
  saveChallenge = async (record: TwoFactorChallengeRecord) => {
    this.challenges.set(record.tokenHash, record);
  };
  findChallengeByTokenHash = async (tokenHash: string) => {
    return this.challenges.get(tokenHash) ?? null;
  };
  updateChallenge = async (record: TwoFactorChallengeRecord) => {
    this.challenges.set(record.tokenHash, record);
  };
  deleteChallenge = async (tokenHash: string) => {
    this.challenges.delete(tokenHash);
  };
}

class MemoryTenantIdentityProviderRepository
  implements TenantIdentityProviderRepository
{
  constructor(readonly records: TenantIdentityProviderRecord[]) {}
  async findByTenantId(tenantId: string) {
    return this.records.find((record) => record.tenantId === tenantId) ?? null;
  }
  async save(record: TenantIdentityProviderRecord) {
    const index = this.records.findIndex(
      (item) => item.tenantId === record.tenantId,
    );
    if (index < 0) this.records.push(record);
    else this.records[index] = record;
  }
}
class MemorySsoLoginAttemptRepository implements SsoLoginAttemptRepository {
  constructor(readonly records: SsoLoginAttemptRecord[]) {}
  async save(record: SsoLoginAttemptRecord) {
    this.records.push(record);
  }
  async findByStateHash(stateHash: string) {
    return (
      this.records.find((record) => record.stateHash === stateHash) ?? null
    );
  }
  async deleteByStateHash(stateHash: string) {
    const index = this.records.findIndex(
      (record) => record.stateHash === stateHash,
    );
    if (index >= 0) this.records.splice(index, 1);
  }
}
class MemorySecretCipher implements SecretCipherPort {
  async encrypt(plainText: string): Promise<EncryptedSecret> {
    return { ciphertext: `cipher:${plainText}`, iv: "iv" };
  }
  async decrypt(encrypted: EncryptedSecret) {
    return encrypted.ciphertext.startsWith("cipher:")
      ? encrypted.ciphertext.slice(7)
      : null;
  }
}

export type TestRequestOptions = {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
};
export type TestResponse = {
  status: number;
  headers: Headers;
  json: <T>() => Promise<T>;
  text: () => Promise<string>;
};
export type InMemoryDependencies = ReturnType<
  typeof createInMemoryDependencies
>;

export const createInMemoryDependencies = () => {
  const state = {
    users: [] as UserRecord[],
    sessions: [] as { tokenHash: string; userId: string; expiresAt: string }[],
    invitations: [] as InvitationRecord[],
    dataSources: [] as DataSourceRecord[],
    imports: [] as {
      importId: string;
      tenantId: string;
      dataSourceId: string;
      rows: ImportedRowRecord[];
    }[],
    questions: [] as QuestionRecord[],
    answers: [] as AnswerRecord[],
    spotSupportRequests: [] as SpotSupportRequestRecord[],
    aiUsage: [] as {
      tenantId: string;
      questionId: string;
      costUsdMicros: number;
      recordedAt: string;
    }[],
    auditLogs: [] as AuditLogRecord[],
    tenants: [] as TenantRecord[],
    roles: [] as RoleRecord[],
    terms: [] as TermRecord[],
    rules: [] as RuleRecord[],
    identityProviders: [] as TenantIdentityProviderRecord[],
    ssoAttempts: [] as SsoLoginAttemptRecord[],
    operatorErrorRecords: [],
  };
  const modelCalls: Parameters<ModelPort["converse"]>[0][] = [];
  const model: ModelPort = {
    converse: async (input) => {
      modelCalls.push(input);
      throw new Error("model response not configured");
    },
  };
  const importPage: ImportPagePort = {
    fetchPage: async () => {
      throw new Error("page response not configured");
    },
  };
  const sqlExecutor = {
    execute: async (_input: {
      tenantId: string;
      importId: string;
      guardedSql: string;
    }) => [] as Record<string, string | number | null>[],
  };
  const oidc: OidcProviderPort & {
    discovery: OidcDiscoveryDocument | null;
    jwks: OidcJwkSet | null;
    token: { idToken: string } | null;
  } = {
    discovery: null,
    jwks: null,
    token: null,
    discover: async () => oidc.discovery,
    fetchJwks: async () => oidc.jwks,
    exchangeAuthorizationCode: async () => oidc.token,
  };
  const cipher = new WebCryptoTotpSecretCipher(
    btoa(String.fromCharCode(...new Uint8Array(32))),
  );
  const dependencies = {
    state,
    users: new MemoryUserRepository(state.users),
    sessions: new MemorySessionRepository(state.sessions, () =>
      dependencies.clock.now(),
    ),
    accountInvitations: new MemoryInvitationRepository(
      state.invitations,
      testPasswordHasher,
    ),
    passwordHasher: testPasswordHasher,
    dataSources: new MemoryDataSourceRepository(state.dataSources),
    importedRows: new MemoryImportedRowRepository(state.imports),
    questions: new MemoryQuestionRepository(state.questions, state.answers),
    spotSupportRequests: new MemorySpotSupportRepository(
      state.spotSupportRequests,
    ),
    aiUsage: new MemoryAiUsageRepository(state.aiUsage),
    auditLogs: new MemoryAuditLogRepository(state.auditLogs),
    tenants: new MemoryTenantRepository(state.tenants),
    roles: new MemoryRoleRepository(state.roles),
    terms: new MemoryTermRepository(state.terms),
    rules: new MemoryRuleRepository(state.rules),
    identityProviders: new MemoryTenantIdentityProviderRepository(
      state.identityProviders,
    ),
    ssoAttempts: new MemorySsoLoginAttemptRepository(state.ssoAttempts),
    oidc,
    secretCipher: new MemorySecretCipher(),
    twoFactor: new MemoryTwoFactorRepository(),
    cipher,
    operatorErrorRecords: new InMemoryOperatorErrorRecordRepository(),
    emailSender: new InMemoryEmailSender(),
    operatorEmail: null,
    mailFrom: null,
    allowUnlimitedEntryForLocalDevelopment: true,
    allowedImportHosts: ["www.example-brand.test"],
    model,
    modelCalls,
    importPage,
    sqlExecutor,
    clock: { now: () => "2026-01-01T00:00:00.000Z" },
    ids: { next: () => crypto.randomUUID() },
    tokens: { next: () => crypto.randomUUID() },
  };
  return dependencies;
};

export const requestJson = async (
  app: { request: (input: Request) => Promise<Response> },
  path: string,
  options: TestRequestOptions = {},
): Promise<TestResponse> => {
  const response = await app.request(
    new Request(`https://test.invalid${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.body === undefined
          ? {}
          : { "content-type": "application/json" }),
        ...options.headers,
      },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  );
  return {
    status: response.status,
    headers: response.headers,
    json: () => response.json() as Promise<never>,
    text: () => response.text(),
  };
};
export const cookieFrom = (response: TestResponse): string => {
  const cookie = response.headers.get("set-cookie");
  if (!cookie) throw new Error("session cookie missing");
  return cookie.split(";", 1)[0] as string;
};
