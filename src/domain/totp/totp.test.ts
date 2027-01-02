import { describe, expect, it } from "vitest";
import { rfc6238TestSecretBase32 } from "./rfc6238TestSecret.testSupport";
import {
  generateTotpSecret,
  isTotpCodeShape,
  matchTotpCode,
  totpCodeForStep,
  totpDigits,
  totpOtpauthUri,
  totpStepAt,
  totpStepSeconds,
} from "./totp";

const secret = rfc6238TestSecretBase32;

describe("TOTP", () => {
  it("uses the RFC 6238 SHA-1 vectors", async () => {
    const cases = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
    ] as const;
    expect(totpStepSeconds).toBe(30);
    expect(totpDigits).toBe(6);
    for (const [unixSeconds, expected] of cases) {
      await expect(
        totpCodeForStep(secret, totpStepAt(unixSeconds)),
      ).resolves.toBe(expected);
    }
  });

  it("matches only the adjacent time window and rejects malformed codes", async () => {
    const cases = [
      { unixSeconds: 59, code: "287082", expected: 1 },
      { unixSeconds: 59, code: "005924", expected: null },
      { unixSeconds: 59, code: " 287082 ", expected: 1 },
      { unixSeconds: 59, code: "28708", expected: null },
      { unixSeconds: 59, code: "１２７０８２", expected: null },
    ] as const;
    for (const testCase of cases) {
      await expect(
        matchTotpCode(secret, testCase.code, testCase.unixSeconds),
      ).resolves.toBe(testCase.expected);
    }
  });

  it("generates RFC 4648 secrets and an encoded otpauth URI", () => {
    const generated = generateTotpSecret();
    expect(generated).toMatch(/^[A-Z2-7]+$/);
    expect(generated).toHaveLength(32);
    expect(isTotpCodeShape("123456")).toBe(true);
    expect(isTotpCodeShape(" 123456 ")).toBe(true);
    expect(isTotpCodeShape("12345")).toBe(false);
    expect(
      totpOtpauthUri({
        secretBase32: secret,
        accountName: "a user@example.invalid",
        issuer: "Acme / Data",
      }),
    ).toBe(
      `otpauth://totp/Acme%20%2F%20Data:a%20user%40example.invalid?secret=${secret}&issuer=Acme%20%2F%20Data&algorithm=SHA1&digits=6&period=30`,
    );
  });
});
