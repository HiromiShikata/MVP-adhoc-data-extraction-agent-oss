import { describe, expect, it } from "vitest";
import { blankRatio, checkResult } from "./resultCheck";

describe("result check", () => {
  it("calculates blank ratios with table-driven rows", () => {
    const cases = [
      { rows: [], column: "name", expected: 0 },
      {
        rows: [
          { name: null },
          { name: undefined },
          { name: "" },
          { name: "ok" },
        ],
        column: "name",
        expected: 0.75,
      },
      {
        rows: [{ name: "ok" }, { name: "also ok" }],
        column: "name",
        expected: 0,
      },
    ];

    for (const testCase of cases) {
      expect(blankRatio(testCase.rows, testCase.column)).toBe(
        testCase.expected,
      );
    }
  });

  it("checks blank thresholds and changed values", () => {
    const cases = [
      {
        name: "valid result at default threshold",
        input: {
          rows: [
            { key: "a", name: "A" },
            { key: "b", name: "B" },
            { key: "c", name: null },
            { key: "d", name: "D" },
            { key: "e", name: "E" },
          ],
          columns: ["name"],
          previousRowsByKey: new Map([["a", { key: "a", name: "A" }]]),
        },
        expected: { ok: true, issues: [] },
      },
      {
        name: "blank ratio over threshold",
        input: {
          rows: [
            { key: "a", name: null },
            { key: "b", name: "B" },
            { key: "c", name: "C" },
            { key: "d", name: "D" },
            { key: "e", name: "E" },
          ],
          columns: ["name"],
          previousRowsByKey: new Map(),
        },
        expected: {
          ok: false,
          issues: [{ kind: "blank_ratio_over_threshold", column: "name" }],
        },
      },
      {
        name: "exact threshold is allowed",
        input: {
          rows: [
            { key: "a", name: null },
            { key: "b", name: "B" },
            { key: "c", name: "C" },
            { key: "d", name: "D" },
            { key: "e", name: "E" },
          ],
          columns: ["name"],
          previousRowsByKey: new Map(),
          threshold: 0.2,
        },
        expected: { ok: true, issues: [] },
      },
      {
        name: "value changed between imports",
        input: {
          rows: [{ key: "a", name: "new" }],
          columns: ["name"],
          previousRowsByKey: new Map([["a", { key: "a", name: "old" }]]),
        },
        expected: {
          ok: false,
          issues: [{ kind: "value_changed_between_imports", rowKey: "a" }],
        },
      },
    ];

    for (const testCase of cases) {
      expect(checkResult(testCase.input), testCase.name).toEqual(
        testCase.expected,
      );
    }
  });
});
