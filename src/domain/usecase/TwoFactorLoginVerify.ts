import { recoveryCodeHash } from "../crypto/sha256Hex";
import { isTotpCodeShape, matchTotpCode } from "../totp/totp";
import type { TwoFactorRepository } from "./adapter-interface/repository/TwoFactorRepository";
import type { SecretCipher } from "./adapter-interface/SecretCipher";

type Dependencies = { twoFactor: TwoFactorRepository; cipher: SecretCipher };
export const verifyTwoFactorLogin = async (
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
  if (!isTotpCodeShape(input.code)) {
    const used = await deps.twoFactor.consumeRecoveryCode(
      input.userId,
      await recoveryCodeHash(input.code),
    );
    return used
      ? { ok: true as const, method: "recovery" as const }
      : { ok: false as const, reason: "invalid_code" as const };
  }
  const step = await matchTotpCode(
    await deps.cipher.decrypt(current.encryptedSecret),
    input.code,
    input.nowUnixSeconds,
  );
  if (
    step === null ||
    (current.lastUsedStep !== null && step <= current.lastUsedStep)
  )
    return { ok: false as const, reason: "invalid_code" as const };
  await deps.twoFactor.saveSecret({ ...current, lastUsedStep: step });
  return { ok: true as const, method: "totp" as const };
};
