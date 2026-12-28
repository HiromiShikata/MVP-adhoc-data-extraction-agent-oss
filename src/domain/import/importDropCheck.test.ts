import { describe, expect, it } from "vitest";
import { isSuspiciousDrop } from "./importDropCheck";

describe("import drop check", () => {
  it("detects only strict drops below half", () => {
    const cases = [
      { previousRowCount: 100, currentRowCount: 49, expected: true },
      { previousRowCount: 100, currentRowCount: 50, expected: false },
      { previousRowCount: 100, currentRowCount: 75, expected: false },
      { previousRowCount: 0, currentRowCount: 0, expected: false },
      { previousRowCount: 0, currentRowCount: 1, expected: false },
      { previousRowCount: 1, currentRowCount: 0, expected: true },
    ];

    for (const testCase of cases) {
      expect(
        isSuspiciousDrop(testCase.previousRowCount, testCase.currentRowCount),
      ).toBe(testCase.expected);
    }
  });
});
