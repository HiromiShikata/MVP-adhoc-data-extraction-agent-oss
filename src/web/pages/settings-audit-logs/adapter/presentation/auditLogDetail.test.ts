import { describe, expect, it } from "vitest";
import {
  auditLogActionSegments,
  auditLogOccurredAtLabel,
  auditLogTargetLabel,
  auditLogTargetType,
} from "./auditLogDetail";

describe("audit log target type", () => {
  it("reads targetType from the detail JSON and returns null when it cannot be read", () => {
    const cases: Array<{ input: string; expected: string | null }> = [
      {
        input: '{"targetType":"role","targetId":"role-1","changes":null}',
        expected: "role",
      },
      {
        input: '{"targetType":"source","targetId":null,"changes":{}}',
        expected: "source",
      },
      { input: '{"targetId":"role-1","changes":null}', expected: null },
      { input: '{"targetType":1,"targetId":null}', expected: null },
      { input: "not json", expected: null },
      { input: "", expected: null },
      { input: "null", expected: null },
      { input: '"role"', expected: null },
      { input: "[]", expected: null },
    ];

    for (const testCase of cases) {
      expect(auditLogTargetType(testCase.input)).toBe(testCase.expected);
    }
  });
});

describe("audit log target label", () => {
  it("returns the Japanese label for each target type and the raw type for an unknown one", () => {
    const cases: Array<{ input: string | null; expected: string }> = [
      { input: "tenant", expected: "テナント" },
      { input: "role", expected: "ロール" },
      { input: "source", expected: "データ源" },
      { input: "data_source", expected: "データ源" },
      { input: null, expected: "—" },
      { input: "unknown_type", expected: "unknown_type" },
    ];

    for (const testCase of cases) {
      expect(auditLogTargetLabel(testCase.input)).toBe(testCase.expected);
    }
  });
});

describe("audit log occurred-at label", () => {
  it("formats the instant in Japan time to minutes and returns invalid input unchanged", () => {
    const cases: Array<{ input: string; expected: string }> = [
      { input: "2026-12-28T00:12:00.000Z", expected: "2026-12-28 09:12" },
      { input: "2026-12-27T15:04:59.999Z", expected: "2026-12-28 00:04" },
      { input: "not a date", expected: "not a date" },
    ];

    for (const testCase of cases) {
      expect(auditLogOccurredAtLabel(testCase.input)).toBe(testCase.expected);
    }
  });
});

describe("audit log action segments", () => {
  it("splits an action code only after each dot so it wraps at dot boundaries", () => {
    const cases: Array<{
      input: string;
      expected: Array<{ start: number; text: string }>;
    }> = [
      {
        input: "auth.login.success",
        expected: [
          { start: 0, text: "auth." },
          { start: 5, text: "login." },
          { start: 11, text: "success" },
        ],
      },
      {
        input: "role.create",
        expected: [
          { start: 0, text: "role." },
          { start: 5, text: "create" },
        ],
      },
      { input: "logout", expected: [{ start: 0, text: "logout" }] },
    ];

    for (const testCase of cases) {
      expect(auditLogActionSegments(testCase.input)).toEqual(testCase.expected);
    }
  });
});
