import { describe, expect, it } from "vitest";
import { canStartQuestion, usdMicrosForUsage } from "./aiCost";

describe("AI cost cap", () => {
  it("calculates usage cost in rounded-up micro-USD", () => {
    const cases = [
      {
        usage: {
          inputTokens: 30000,
          cacheReadTokens: 120000,
          outputTokens: 5000,
        },
        expected: 56250,
      },
      {
        usage: { inputTokens: 1, cacheReadTokens: 1, outputTokens: 1 },
        expected: 13,
      },
      {
        usage: { inputTokens: 1001, cacheReadTokens: 0, outputTokens: 0 },
        expected: 351,
      },
      {
        usage: { inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 },
        expected: 0,
      },
    ];

    for (const testCase of cases) {
      expect(usdMicrosForUsage(testCase.usage)).toBe(testCase.expected);
    }
  });

  it("starts questions only below the spending cap", () => {
    const cases = [
      { spentUsdMicros: 999, capUsdMicros: 1000, expected: true },
      { spentUsdMicros: 1000, capUsdMicros: 1000, expected: false },
      { spentUsdMicros: 1001, capUsdMicros: 1000, expected: false },
    ];

    for (const testCase of cases) {
      expect(
        canStartQuestion(testCase),
        `${testCase.spentUsdMicros}/${testCase.capUsdMicros}`,
      ).toBe(testCase.expected);
    }
  });
});
