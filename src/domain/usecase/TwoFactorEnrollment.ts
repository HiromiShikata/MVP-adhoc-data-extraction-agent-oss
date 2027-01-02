import { recoveryCodeHash } from "../crypto/sha256Hex";
import {
  generateTotpSecret,
  matchTotpCode,
  totpOtpauthUri,
} from "../totp/totp";
import type { TwoFactorRepository } from "./adapter-interface/repository/TwoFactorRepository";
import type { SecretCipher } from "./adapter-interface/SecretCipher";
import {
  clearTwoFactorUserFailures,
  isTwoFactorLockedOut,
  recordTwoFactorUserFailure,
} from "./TwoFactorLockout";

type Dependencies = { twoFactor: TwoFactorRepository; cipher: SecretCipher };
const recoveryCode = (): string => {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(8);
  let value = "";
  while (value.length < 8) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < 252) value += alphabet[byte % alphabet.length];
      if (value.length === 8) break;
    }
  }
  return `${value.slice(0, 4)}-${value.slice(4)}`;
};

export const startTwoFactorEnrollment = async (
  deps: Dependencies,
  input: {
    userId: string;
    accountName: string;
    issuer: string;
  },
) => {
  const current = await deps.twoFactor.findSecretByUserId(input.userId);
  if (current?.enabledAt)
    return { ok: false as const, reason: "already_enabled" as const };
  const secretBase32 = generateTotpSecret();
  const recoveryCodes = new Set<string>();
  while (recoveryCodes.size < 10) recoveryCodes.add(recoveryCode());
  await deps.twoFactor.saveSecret({
    userId: input.userId,
    encryptedSecret: await deps.cipher.encrypt(secretBase32),
    enabledAt: null,
    lastUsedStep: null,
  });
  await deps.twoFactor.replaceRecoveryCodes(
    input.userId,
    await Promise.all([...recoveryCodes].map(recoveryCodeHash)),
  );
  return {
    ok: true as const,
    secret: secretBase32,
    otpauthUri: totpOtpauthUri({
      secretBase32,
      accountName: input.accountName,
      issuer: input.issuer,
    }),
    recoveryCodes: [...recoveryCodes],
  };
};
export const confirmTwoFactorEnrollment = async (
  deps: Dependencies,
  input: {
    userId: string;
    code: string;
    nowUnixSeconds: number;
    nowIso: string;
  },
) => {
  const current = await deps.twoFactor.findSecretByUserId(input.userId);
  if (!current || current.enabledAt)
    return { ok: false as const, reason: "no_pending_enrollment" as const };
  if (
    await isTwoFactorLockedOut(
      { twoFactor: deps.twoFactor },
      { userId: input.userId, nowIso: input.nowIso },
    )
  )
    return { ok: false as const, reason: "locked" as const };
  const step = await matchTotpCode(
    await deps.cipher.decrypt(current.encryptedSecret),
    input.code,
    input.nowUnixSeconds,
  );
  if (step === null) {
    const reservedAttempts = await recordTwoFactorUserFailure(
      { twoFactor: deps.twoFactor },
      { userId: input.userId, nowIso: input.nowIso },
    );
    if (reservedAttempts === null)
      return { ok: false as const, reason: "locked" as const };
    return { ok: false as const, reason: "invalid_code" as const };
  }
  await deps.twoFactor.saveSecret({
    ...current,
    enabledAt: input.nowIso,
    lastUsedStep: step,
  });
  await clearTwoFactorUserFailures(
    { twoFactor: deps.twoFactor },
    { userId: input.userId },
  );
  return { ok: true as const };
};
export const disableTwoFactor = async (
  deps: Dependencies,
  input: {
    userId: string;
    code: string;
    nowUnixSeconds: number;
    nowIso: string;
  },
) => {
  const current = await deps.twoFactor.findSecretByUserId(input.userId);
  if (!current?.enabledAt)
    return { ok: false as const, reason: "not_enabled" as const };
  if (
    await isTwoFactorLockedOut(
      { twoFactor: deps.twoFactor },
      { userId: input.userId, nowIso: input.nowIso },
    )
  )
    return { ok: false as const, reason: "locked" as const };
  const step = await matchTotpCode(
    await deps.cipher.decrypt(current.encryptedSecret),
    input.code,
    input.nowUnixSeconds,
  );
  const recoveryUsed =
    step === null && !/^\d{6}$/.test(input.code.trim())
      ? await deps.twoFactor.consumeRecoveryCode(
          input.userId,
          await recoveryCodeHash(input.code),
        )
      : false;
  if (step === null && !recoveryUsed) {
    const reservedAttempts = await recordTwoFactorUserFailure(
      { twoFactor: deps.twoFactor },
      { userId: input.userId, nowIso: input.nowIso },
    );
    if (reservedAttempts === null)
      return { ok: false as const, reason: "locked" as const };
    return { ok: false as const, reason: "invalid_code" as const };
  }
  await deps.twoFactor.deleteSecret(input.userId);
  await clearTwoFactorUserFailures(
    { twoFactor: deps.twoFactor },
    { userId: input.userId },
  );
  return { ok: true as const };
};
