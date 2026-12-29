import { WebCryptoSecretCipher } from "../adapter/crypto/WebCryptoSecretCipher";
import { HttpImportPage } from "../adapter/import/HttpImportPage";
import { AmazonSesEmailSender } from "../adapter/mail/AmazonSesEmailSender";
import { WorkersAiModel } from "../adapter/model/WorkersAiModel";
import { D1AccountInvitationRepository } from "../adapter/repository/D1AccountInvitationRepository";
import { D1AiCapNoticeRepository } from "../adapter/repository/D1AiCapNoticeRepository";
import { D1AiUsageRepository } from "../adapter/repository/D1AiUsageRepository";
import { D1AuditLogRepository } from "../adapter/repository/D1AuditLogRepository";
import { D1DataSourceRepository } from "../adapter/repository/D1DataSourceRepository";
import { D1FileImportRepository } from "../adapter/repository/D1FileImportRepository";
import { D1ImportedRowRepository } from "../adapter/repository/D1ImportedRowRepository";
import { D1LegacyPageTenantLinkRepository } from "../adapter/repository/D1LegacyPageTenantLinkRepository";
import { D1OperatorErrorRecordRepository } from "../adapter/repository/D1OperatorErrorRecordRepository";
import { D1QuestionRepository } from "../adapter/repository/D1QuestionRepository";
import { D1RoleRepository } from "../adapter/repository/D1RoleRepository";
import { D1RuleRepository } from "../adapter/repository/D1RuleRepository";
import { D1SessionRepository } from "../adapter/repository/D1SessionRepository";
import { D1SpotSupportRequestRepository } from "../adapter/repository/D1SpotSupportRequestRepository";
import { D1SsoLoginAttemptRepository } from "../adapter/repository/D1SsoLoginAttemptRepository";
import { D1TenantDataRepository } from "../adapter/repository/D1TenantDataRepository";
import { D1TenantExportRepository } from "../adapter/repository/D1TenantExportRepository";
import { D1TenantIdentityProviderRepository } from "../adapter/repository/D1TenantIdentityProviderRepository";
import { D1TenantRepository } from "../adapter/repository/D1TenantRepository";
import { D1TermRepository } from "../adapter/repository/D1TermRepository";
import { D1UserRepository } from "../adapter/repository/D1UserRepository";
import { R2TenantFileRepository } from "../adapter/repository/R2TenantFileRepository";
import { D1SqlExecutor } from "../adapter/sql/D1SqlExecutor";
import { FetchOidcProvider } from "../adapter/sso/FetchOidcProvider";
import { R2FileStorage } from "../adapter/storage/R2FileStorage";
import { R2LegacyPageStorage } from "../adapter/storage/R2LegacyPageStorage";
import { R2TenantExportFileRepository } from "../adapter/storage/R2TenantExportFileRepository";
import {
  GENERAL_IMPORT_HOSTS,
  parseAllowedImportHosts,
} from "../domain/import/allowedImportHosts";
import { notifyOperatorImmediately } from "../domain/operatorNotice/notifyOperator";
import { productionPasswordHasher } from "../domain/password/passwordHash";
import type { SecretCipherPort } from "../domain/usecase/adapter-interface/crypto/SecretCipherPort";
import type { RateLimitBinding } from "./app";
import { deleteExpiredTenantData } from "../domain/usecase/DeleteExpiredTenantData";
import { createWorkerApp } from "./app";
import { runScheduledJobs } from "./scheduled";

type Environment = {
  DB: D1Database;
  AI: Ai;
  FILES: R2Bucket;
  WORKERS_AI_MODEL?: string;
  GIT_COMMIT?: string;
  SSO_SECRET_ENCRYPTION_KEY?: string;
  OPERATOR_EMAIL?: string;
  MAIL_FROM?: string;
  SES_REGION?: string;
  SES_ENDPOINT?: string;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  ALLOWED_IMPORT_HOSTS?: string;
  RATE_LIMIT_IP_AND_EMAIL?: RateLimitBinding;
  RATE_LIMIT_IP?: RateLimitBinding;
  ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT?: string;
  TENANT_EXPORT_ENABLED?: string;
  TENANT_DATA_DELETION_ENABLED?: string;
  LEGACY_PAGE_MIGRATION_ENABLED?: string;
};
const secretCipherFrom = (
  keyBase64: string | undefined,
): SecretCipherPort | null => {
  if (!keyBase64) return null;
  try {
    return new WebCryptoSecretCipher(keyBase64);
  } catch {
    return null;
  }
};
export const dependencies = (environment: Environment) => ({
  users: new D1UserRepository(environment.DB),
  sessions: new D1SessionRepository(environment.DB),
  dataSources: new D1DataSourceRepository(environment.DB),
  questions: new D1QuestionRepository(environment.DB),
  model: new WorkersAiModel({
    run: (model: string, input: unknown) =>
      environment.AI.run(
        model,
        input as Record<string, unknown>,
      ) as Promise<unknown>,
  }),
  importPage: new HttpImportPage(
    fetch.bind(globalThis),
    new R2FileStorage(environment.FILES),
  ),
  accountInvitations: new D1AccountInvitationRepository(
    environment.DB,
    productionPasswordHasher,
  ),
  passwordHasher: productionPasswordHasher,
  importedRows: new D1ImportedRowRepository(environment.DB),
  spotSupportRequests: new D1SpotSupportRequestRepository(environment.DB),
  aiUsage: new D1AiUsageRepository(environment.DB),
  aiCapNoticeRepository: new D1AiCapNoticeRepository(environment.DB),
  auditLogs: new D1AuditLogRepository(environment.DB),
  tenants: new D1TenantRepository(environment.DB),
  roles: new D1RoleRepository(environment.DB),
  terms: new D1TermRepository(environment.DB),
  identityProviders: new D1TenantIdentityProviderRepository(environment.DB),
  ssoAttempts: new D1SsoLoginAttemptRepository(environment.DB),
  oidc: new FetchOidcProvider(),
  secretCipher: secretCipherFrom(environment.SSO_SECRET_ENCRYPTION_KEY),
  rules: new D1RuleRepository(environment.DB),
  tenantData: new D1TenantDataRepository(environment.DB),
  tenantFiles: new R2TenantFileRepository(environment.FILES),
  sqlExecutor: new D1SqlExecutor(environment.DB),
  imports: new D1FileImportRepository(environment.DB),
  clock: { now: () => new Date().toISOString() },
  ids: { next: () => crypto.randomUUID() },
  tokens: { next: () => crypto.randomUUID() },
  operatorErrorRecords: new D1OperatorErrorRecordRepository(environment.DB),
  emailSender: new AmazonSesEmailSender({
    region: environment.SES_REGION ?? "",
    ...(environment.SES_ENDPOINT ? { endpoint: environment.SES_ENDPOINT } : {}),
    credentials: {
      accessKeyId: environment.AWS_ACCESS_KEY_ID ?? "",
      secretAccessKey: environment.AWS_SECRET_ACCESS_KEY ?? "",
    },
    fetch: fetch.bind(globalThis),
    now: () => new Date(),
  }),
  operatorEmail: environment.OPERATOR_EMAIL ?? null,
  mailFrom: environment.MAIL_FROM ?? null,
  allowUnlimitedEntryForLocalDevelopment:
    environment.ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT === "true",
  ...(environment.RATE_LIMIT_IP_AND_EMAIL && environment.RATE_LIMIT_IP
    ? {
        entryRateLimit: {
          ipAndEmail: environment.RATE_LIMIT_IP_AND_EMAIL,
          ip: environment.RATE_LIMIT_IP,
        },
      }
    : {}),
  tenantExportEnabled: environment.TENANT_EXPORT_ENABLED === "true",
  tenantExports: new D1TenantExportRepository(environment.DB),
  tenantExportFiles: new R2TenantExportFileRepository(environment.FILES),
  legacyPageMigrationEnabled: environment.LEGACY_PAGE_MIGRATION_ENABLED ?? "",
  legacyPageTenantLinks: new D1LegacyPageTenantLinkRepository(environment.DB),
  legacyPageStorage: new R2LegacyPageStorage(environment.FILES),
});
export type WorkerDependencies = ReturnType<typeof dependencies>;

export const TENANT_DATA_DELETION_CRON = "0 3 * * *";

export const runScheduledTenantDataDeletion = async (
  environment: Environment,
  scheduledTime: number,
  deleteExpired: typeof deleteExpiredTenantData = deleteExpiredTenantData,
): Promise<boolean> => {
  if (environment.TENANT_DATA_DELETION_ENABLED !== "true") return false;
  await deleteExpired(
    {
      tenants: new D1TenantRepository(environment.DB),
      tenantData: new D1TenantDataRepository(environment.DB),
      tenantFiles: new R2TenantFileRepository(environment.FILES),
    },
    new Date(scheduledTime).toISOString(),
  );
  return true;
};

export const scheduled = (
  event: ScheduledController,
  environment: Environment,
  context: ExecutionContext,
) => {
  const deps = dependencies(environment);
  const deletion =
    event.cron === TENANT_DATA_DELETION_CRON
      ? runScheduledTenantDataDeletion(environment, event.scheduledTime).catch(
          async (error) => {
            const detail = `tenantDataDeletion: ${error instanceof Error ? error.message : String(error)}`;
            const occurredAt = new Date().toISOString();
            await deps.operatorErrorRecords.save({
              id: deps.ids.next(),
              occurredAt,
              category: "scheduledJobFailure",
              detail,
              summarizedAt: null,
            });
            try {
              const notificationResult = await notifyOperatorImmediately(
                {
                  emailSender: deps.emailSender,
                  operatorEmail: environment.OPERATOR_EMAIL ?? null,
                  mailFrom: environment.MAIL_FROM ?? null,
                },
                { category: "scheduledJobFailure", detail, occurredAt },
              );
              if (notificationResult.status === "failed")
                console.error(notificationResult);
            } catch (notificationError) {
              console.error(notificationError);
            }
            throw error;
          },
        )
      : Promise.resolve(false);
  context.waitUntil(
    Promise.all([
      runScheduledJobs(event.cron, {
        records: deps.operatorErrorRecords,
        emailSender: deps.emailSender,
        operatorEmail: environment.OPERATOR_EMAIL ?? null,
        mailFrom: environment.MAIL_FROM ?? null,
        now: new Date(),
        ids: deps.ids,
      }),
      deletion,
    ]),
  );
};

export default {
  scheduled,
  fetch(request: Request, environment: Environment) {
    return createWorkerApp({
      ...dependencies(environment),
      allowedImportHosts: [
        ...GENERAL_IMPORT_HOSTS,
        ...parseAllowedImportHosts(environment.ALLOWED_IMPORT_HOSTS),
      ],
      gitCommit: environment.GIT_COMMIT ?? "development",
    }).fetch(request);
  },
};
