import { describe, expect, it } from "vitest";
import { ssoSettingsScreenEnabled } from "./ssoSettingsScreenEnabled";

describe("ssoSettingsScreenEnabled", () => {
  it("is on only for the exact string true", () => {
    const cases = [
      { value: "true", enabled: true },
      { value: "false", enabled: false },
      { value: "", enabled: false },
      { value: undefined, enabled: false },
      { value: "TRUE", enabled: false },
      { value: "1", enabled: false },
    ] as const;
    for (const testCase of cases)
      expect(
        ssoSettingsScreenEnabled(testCase.value),
        String(testCase.value),
      ).toBe(testCase.enabled);
  });
});
