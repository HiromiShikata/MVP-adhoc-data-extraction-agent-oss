import { describe, expect, it } from "vitest";
import { passwordResetTokenHash } from "./passwordResetTokenHash";

describe("passwordResetTokenHash", () => {
  it("AC-4: hashes a raw token as a different 64-digit lowercase SHA-256 hexadecimal string", async () => {
    const hash = await passwordResetTokenHash("raw-password-reset-token");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    await expect(
      passwordResetTokenHash("raw-password-reset-token"),
    ).resolves.toBe(hash);
    await expect(passwordResetTokenHash("another-token")).resolves.not.toBe(
      hash,
    );
  });
});
