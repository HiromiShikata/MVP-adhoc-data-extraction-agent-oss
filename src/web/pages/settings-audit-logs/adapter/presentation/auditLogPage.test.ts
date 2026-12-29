import { describe, expect, it } from "vitest";
import type { AuditLogQuery } from "../../../../../domain/audit/auditLogQuery";
import {
  auditLogFetchErrorMessage,
  auditLogFormValuesToQuery,
  auditLogPageSummary,
} from "./auditLogPage";

const fetchFailureMessage = "監査ログを取得できませんでした";

describe("audit log page summary", () => {
  it("derives the displayed range and paging flags from the page position", () => {
    const cases: Array<{
      input: { offset: number; limit: number; total: number; count: number };
      expected: {
        first: number;
        last: number;
        hasPrevious: boolean;
        hasNext: boolean;
      };
    }> = [
      {
        input: { offset: 0, limit: 20, total: 45, count: 20 },
        expected: { first: 1, last: 20, hasPrevious: false, hasNext: true },
      },
      {
        input: { offset: 20, limit: 20, total: 45, count: 20 },
        expected: { first: 21, last: 40, hasPrevious: true, hasNext: true },
      },
      {
        input: { offset: 40, limit: 20, total: 45, count: 5 },
        expected: { first: 41, last: 45, hasPrevious: true, hasNext: false },
      },
      {
        input: { offset: 0, limit: 20, total: 0, count: 0 },
        expected: { first: 0, last: 0, hasPrevious: false, hasNext: false },
      },
      {
        input: { offset: 100, limit: 20, total: 45, count: 0 },
        expected: { first: 0, last: 0, hasPrevious: true, hasNext: false },
      },
    ];

    for (const testCase of cases) {
      expect(auditLogPageSummary(testCase.input)).toEqual(testCase.expected);
    }
  });
});

describe("audit log form values to query", () => {
  it("converts the form values into a first-page query", () => {
    const cases: Array<{
      input: {
        values: { from: string; to: string; action: string };
        paging: { limit: number };
      };
      expected: AuditLogQuery;
    }> = [
      {
        input: {
          values: {
            from: "2026-12-01T09:00",
            to: "2026-12-31T18:30",
            action: "imports.run",
          },
          paging: { limit: 50 },
        },
        expected: {
          from: new Date(2026, 11, 1, 9, 0).toISOString(),
          to: new Date(2026, 11, 31, 18, 30).toISOString(),
          action: "imports.run",
          limit: 50,
          offset: 0,
        },
      },
      {
        input: {
          values: { from: "", to: "", action: "" },
          paging: { limit: 20 },
        },
        expected: {
          from: null,
          to: null,
          action: null,
          limit: 20,
          offset: 0,
        },
      },
      {
        input: {
          values: { from: "2026-12-01T09:00", to: "", action: "" },
          paging: { limit: 20 },
        },
        expected: {
          from: new Date(2026, 11, 1, 9, 0).toISOString(),
          to: null,
          action: null,
          limit: 20,
          offset: 0,
        },
      },
      {
        input: {
          values: { from: "", to: "2026-12-31T18:30", action: "" },
          paging: { limit: 20 },
        },
        expected: {
          from: null,
          to: new Date(2026, 11, 31, 18, 30).toISOString(),
          action: null,
          limit: 20,
          offset: 0,
        },
      },
      {
        input: {
          values: { from: "", to: "", action: "users.manage" },
          paging: { limit: 10 },
        },
        expected: {
          from: null,
          to: null,
          action: "users.manage",
          limit: 10,
          offset: 0,
        },
      },
    ];

    for (const testCase of cases) {
      expect(
        auditLogFormValuesToQuery(testCase.input.values, testCase.input.paging),
      ).toEqual(testCase.expected);
    }
  });
});

describe("audit log fetch error message", () => {
  it("returns the error message for an Error and the fixed fallback for any other cause", () => {
    const cases: Array<{ cause: unknown; expected: string }> = [
      { cause: new Error("network down"), expected: "network down" },
      { cause: "network down", expected: fetchFailureMessage },
      { cause: undefined, expected: fetchFailureMessage },
      { cause: { message: "network down" }, expected: fetchFailureMessage },
    ];

    for (const testCase of cases) {
      expect(auditLogFetchErrorMessage(testCase.cause)).toBe(testCase.expected);
    }
  });
});
