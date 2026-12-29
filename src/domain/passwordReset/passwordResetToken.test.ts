import { describe, expect, it } from "vitest";
import { generatePasswordResetToken } from "./passwordResetToken";

describe("generatePasswordResetToken", () => {
  it("AC-4: generates 100 unique 43-character base64url tokens", () => {
    const tokens = Array.from({ length: 100 }, () =>
      generatePasswordResetToken(),
    );
    expect(new Set(tokens)).toHaveLength(100);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});
