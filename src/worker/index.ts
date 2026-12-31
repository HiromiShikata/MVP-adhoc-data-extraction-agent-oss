import { WebCryptoSecretCipher } from "../adapter/crypto/WebCryptoSecretCipher";
import { HttpImportPage } from "../adapter/import/HttpImportPage";
import { AmazonSesEmailSender } from "../adapter/mail/AmazonSesEmailSender";
import { WorkersAiModel } from "../adapter/model/WorkersAiModel";
import { StripePaymentGateway } from "../adapter/payment/StripePaymentGateway";
import { D1AccountInvitationRepository } from "../adapter/repository/D1AccountInvitationRepository";
import { D1AiCapNoticeRepository } from "../adapter/repository/D1AiCapNoticeRepository";
import { D1AiUsageRepository } from "../adapter/repository/D1AiUsageRepository";
import { D1AuditLogRepository } from "../adapter/repository/D1AuditLogRepository";
import { D1DataSourceRepository } from "../adapter/repository/D1DataSourceRepository";
import { D1FileImportRepository } from "../adapter/repository/D1FileImportRepository";
import { D1ImportedRowRepository } from "../adapter/repository/D1ImportedRowRepository";
import { D1OperatorErrorRecordRepository } from "../adapter/repository/D1OperatorErrorRecordRepository";
import { D1QuestionRepository } from "../adapter/repository/D1QuestionRepository";
import { D1RoleRepository } from "../adapter/repository/D1RoleRepository";
import { D1RuleRepository } from "../adapter/repository/D1RuleRepository";
import { D1SessionRepository } from "../adapter/repository/D1SessionRepository";
import { D1SignupRepository } from "../adapter/repository/D1SignupRepository";
import { D1SpotSupportRequestRepository } from "../adapter/repository/D1SpotSupportRequestRepository";
import { D1SsoLoginAttemptRepository } from "../adapter/repository/D1SsoLoginAttemptRepository";
import { D1StripeEventRepository } from "../adapter/repository/D1StripeEventRepository";
import { D1SubscriptionRepository } from "../adapter/repository/D1SubscriptionRepository";
import { D1TenantIdentityProviderRepository } from "../adapter/repository/D1TenantIdentityProviderRepository";
import { D1TenantRepository } from "../adapter/repository/D1TenantRepository";
import { D1TermRepository } from "../adapter/repository/D1TermRepository";
import { D1UserRepository } from "../adapter/repository/D1UserRepository";
import { D1SqlExecutor } from "../adapter/sql/D1SqlExecutor";
import { FetchOidcProvider } from "../adapter/sso/FetchOidcProvider";
import { R2FileStorage } from "../adapter/storage/R2FileStorage";
import { resolveBillingSettings } from "../domain/billing/BillingSettings";
import {
  GENERAL_IMPORT_HOSTS,
  parseAllowedImportHosts,
} from "../domain/import/allowedImportHosts";
import { SignupVerificationEmailMailer } from "../domain/mail/SignupVerificationEmailMailer";
import { productionPasswordHasher } from "../domain/password/passwordHash";
import type { SecretCipherPort } from "../domain/usecase/adapter-interface/crypto/SecretCipherPort";
import type { RateLimitBinding } from "./app";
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
  STRIPE_SECRET_KEY?: string;
  STRIPE_PRICE_ID?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_TAX_RATE_ID?: string;
  PUBLIC_BASE_URL?: string;
  BILLING_ENABLED?: string;
  SUBSCRIPTION_PRICE_MONTHLY_JPY_INCLUDING_TAX?: string;
  PRODUCT_NAME?: string;
  MONTHLY_AI_COST_LIMIT_USD?: string;
  TERMS_VERSION?: string;
};
const billingSettingsFrom = (environment: Environment) => {
  const settings = resolveBillingSettings(environment);
  return {
    productName: settings.productName,
    subscriptionPriceMonthlyJpyIncludingTax:
      settings.subscriptionPriceMonthlyJpyIncludingTax,
    monthlyAiCostLimitUsd: settings.monthlyAiCostLimitUsd,
  };
};
const emailSenderFrom = (environment: Environment) =>
  new AmazonSesEmailSender({
    region: environment.SES_REGION ?? "",
    ...(environment.SES_ENDPOINT ? { endpoint: environment.SES_ENDPOINT } : {}),
    credentials: {
      accessKeyId: environment.AWS_ACCESS_KEY_ID ?? "",
      secretAccessKey: environment.AWS_SECRET_ACCESS_KEY ?? "",
    },
    fetch: fetch.bind(globalThis),
    now: () => new Date(),
  });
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
  signups: new D1SignupRepository(environment.DB),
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
  subscriptions: new D1SubscriptionRepository(environment.DB),
  stripeEvents: new D1StripeEventRepository(environment.DB),
  payment: new StripePaymentGateway(
    {
      apiBaseUrl: "https://api.stripe.com",
      secretKey: environment.STRIPE_SECRET_KEY ?? "",
      priceId: environment.STRIPE_PRICE_ID ?? "",
      taxRateId: environment.STRIPE_TAX_RATE_ID ?? "",
      webhookSecret: environment.STRIPE_WEBHOOK_SECRET ?? "",
    },
    fetch.bind(globalThis),
  ),
  publicBaseUrl: environment.PUBLIC_BASE_URL,
  currentTermsVersion: environment.TERMS_VERSION,
  ...billingSettingsFrom(environment),
  ...(environment.MAIL_FROM && environment.PUBLIC_BASE_URL
    ? {
        signupMailer: new SignupVerificationEmailMailer({
          emailSender: emailSenderFrom(environment),
          from: environment.MAIL_FROM,
          publicBaseUrl: environment.PUBLIC_BASE_URL,
        }),
      }
    : {}),
  billingEnabled: environment.BILLING_ENABLED === "true",
  roles: new D1RoleRepository(environment.DB),
  terms: new D1TermRepository(environment.DB),
  identityProviders: new D1TenantIdentityProviderRepository(environment.DB),
  ssoAttempts: new D1SsoLoginAttemptRepository(environment.DB),
  oidc: new FetchOidcProvider(),
  secretCipher: secretCipherFrom(environment.SSO_SECRET_ENCRYPTION_KEY),
  rules: new D1RuleRepository(environment.DB),
  sqlExecutor: new D1SqlExecutor(environment.DB),
  imports: new D1FileImportRepository(environment.DB),
  clock: { now: () => new Date().toISOString() },
  ids: { next: () => crypto.randomUUID() },
  tokens: { next: () => crypto.randomUUID() },
  operatorErrorRecords: new D1OperatorErrorRecordRepository(environment.DB),
  emailSender: emailSenderFrom(environment),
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
});
export type WorkerDependencies = ReturnType<typeof dependencies>;

export const scheduled = (
  event: ScheduledController,
  environment: Environment,
  context: ExecutionContext,
) => {
  const deps = dependencies(environment);
  context.waitUntil(
    runScheduledJobs(event.cron, {
      records: deps.operatorErrorRecords,
      emailSender: deps.emailSender,
      operatorEmail: environment.OPERATOR_EMAIL ?? null,
      mailFrom: environment.MAIL_FROM ?? null,
      now: new Date(),
      ids: deps.ids,
    }),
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
