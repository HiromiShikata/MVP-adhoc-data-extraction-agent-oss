import { describe, expect, it } from "vitest";
import { ssoSaveErrorMessage } from "./ssoSaveErrorMessage";

const saveResults = [
  "success",
  "invalid_issuer",
  "issuer_unreachable",
  "client_secret_required",
] as const;

describe("ssoSaveErrorMessage", () => {
  it("returns a non-empty message for each save result that does not echo the raw code", () => {
    for (const code of saveResults) {
      const message = ssoSaveErrorMessage(code);
      expect(message, code).not.toBe("");
      expect(message, code).not.toContain(code);
    }
  });
  it("returns a different message for each save result so the Owner can tell them apart", () => {
    const messages = saveResults.map((code) => ssoSaveErrorMessage(code));
    expect(new Set(messages).size).toBe(saveResults.length);
  });
});
