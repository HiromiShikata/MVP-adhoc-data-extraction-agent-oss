import { describe, expect, it } from "vitest";
import type { AuditLogQuery } from "./auditLogQuery";
import {
  auditLogActionCodes,
  auditLogNextOffset,
  auditLogQueryPath,
} from "./auditLogQuery";

type AuditLogQueryResult = ReturnType<typeof auditLogQueryPath>;

const baseQuery: AuditLogQuery = {
  from: null,
  to: null,
  action: null,
  limit: 50,
  offset: 0,
};

describe("audit log query path", () => {
  it("builds the path with from, to, action, limit and offset in order", () => {
    const cases: Array<{ input: AuditLogQuery; expected: string }> = [
      {
        input: baseQuery,
        expected: "/audit-logs?limit=50&offset=0",
      },
      {
        input: { ...baseQuery, from: "2026-12-01T00:00:00.000Z" },
        expected:
          "/audit-logs?from=2026-12-01T00%3A00%3A00.000Z&limit=50&offset=0",
      },
      {
        input: { ...baseQuery, to: "2026-12-02T03:04:05Z" },
        expected: "/audit-logs?to=2026-12-02T03%3A04%3A05Z&limit=50&offset=0",
      },
      {
        input: { ...baseQuery, action: "role.create" },
        expected: "/audit-logs?action=role.create&limit=50&offset=0",
      },
      {
        input: { ...baseQuery, action: "role update" },
        expected: "/audit-logs?action=role%20update&limit=50&offset=0",
      },
      {
        input: { ...baseQuery, action: "a?b&c" },
        expected: "/audit-logs?action=a%3Fb%26c&limit=50&offset=0",
      },
      {
        input: {
          from: "2026-12-01T00:00:00Z",
          to: "2026-12-31T23:59:59.999Z",
          action: "source.import",
          limit: 200,
          offset: 400,
        },
        expected:
          "/audit-logs?from=2026-12-01T00%3A00%3A00Z&to=2026-12-31T23%3A59%3A59.999Z&action=source.import&limit=200&offset=400",
      },
      {
        input: { ...baseQuery, from: "", to: "", action: "" },
        expected: "/audit-logs?limit=50&offset=0",
      },
      {
        input: { ...baseQuery, limit: 1, offset: 1 },
        expected: "/audit-logs?limit=1&offset=1",
      },
    ];

    for (const testCase of cases) {
      expect(auditLogQueryPath(testCase.input)).toEqual({
        kind: "ok",
        path: testCase.expected,
      });
    }
  });

  it("validates from and to as ISO-8601 UTC instants", () => {
    const cases: Array<{
      input: AuditLogQuery;
      expected: AuditLogQueryResult;
    }> = [
      {
        input: { ...baseQuery, from: "2026-12-01T00:00:00Z" },
        expected: {
          kind: "ok",
          path: "/audit-logs?from=2026-12-01T00%3A00%3A00Z&limit=50&offset=0",
        },
      },
      {
        input: { ...baseQuery, from: "2026-12-01T00:00:00.000Z" },
        expected: {
          kind: "ok",
          path: "/audit-logs?from=2026-12-01T00%3A00%3A00.000Z&limit=50&offset=0",
        },
      },
      {
        input: { ...baseQuery, from: "2026-12-01 00:00:00Z" },
        expected: { kind: "invalid", reason: "FROM_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, from: "2026-12-01T00:00:00+00:00" },
        expected: { kind: "invalid", reason: "FROM_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, from: "2026-12-01T00:00:00" },
        expected: { kind: "invalid", reason: "FROM_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, from: "2026-12-01" },
        expected: { kind: "invalid", reason: "FROM_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, from: "not-an-instant" },
        expected: { kind: "invalid", reason: "FROM_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, to: "2026-12-01T00:00:00Z" },
        expected: {
          kind: "ok",
          path: "/audit-logs?to=2026-12-01T00%3A00%3A00Z&limit=50&offset=0",
        },
      },
      {
        input: { ...baseQuery, to: "2026-12-01T00:00:00.000Z" },
        expected: {
          kind: "ok",
          path: "/audit-logs?to=2026-12-01T00%3A00%3A00.000Z&limit=50&offset=0",
        },
      },
      {
        input: { ...baseQuery, to: "2026-12-01 00:00:00Z" },
        expected: { kind: "invalid", reason: "TO_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, to: "2026-12-01T00:00:00+09:00" },
        expected: { kind: "invalid", reason: "TO_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, to: "2026-12-01T00:00:00" },
        expected: { kind: "invalid", reason: "TO_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, to: "2026-12-01" },
        expected: { kind: "invalid", reason: "TO_NOT_ISO_INSTANT" },
      },
      {
        input: { ...baseQuery, to: "not-an-instant" },
        expected: { kind: "invalid", reason: "TO_NOT_ISO_INSTANT" },
      },
      {
        input: {
          ...baseQuery,
          from: "2026-12-01T00:00:00.001Z",
          to: "2026-12-01T00:00:00Z",
        },
        expected: { kind: "invalid", reason: "FROM_AFTER_TO" },
      },
      {
        input: {
          ...baseQuery,
          from: "2027-01-01T00:00:00Z",
          to: "2026-12-31T23:59:59.999Z",
        },
        expected: { kind: "invalid", reason: "FROM_AFTER_TO" },
      },
      {
        input: {
          ...baseQuery,
          from: "2026-12-01T00:00:00Z",
          to: "2026-12-01T00:00:00Z",
        },
        expected: {
          kind: "ok",
          path: "/audit-logs?from=2026-12-01T00%3A00%3A00Z&to=2026-12-01T00%3A00%3A00Z&limit=50&offset=0",
        },
      },
      {
        input: {
          ...baseQuery,
          from: "2026-12-01T00:00:00Z",
          to: "2026-12-01T00:00:00.000Z",
        },
        expected: {
          kind: "ok",
          path: "/audit-logs?from=2026-12-01T00%3A00%3A00Z&to=2026-12-01T00%3A00%3A00.000Z&limit=50&offset=0",
        },
      },
    ];

    for (const testCase of cases) {
      expect(auditLogQueryPath(testCase.input)).toEqual(testCase.expected);
    }
  });

  it("validates limit as an integer from 1 to 200 and offset as an integer of 0 or more", () => {
    const cases: Array<{
      input: AuditLogQuery;
      expected: AuditLogQueryResult;
    }> = [
      {
        input: { ...baseQuery, limit: 1 },
        expected: { kind: "ok", path: "/audit-logs?limit=1&offset=0" },
      },
      {
        input: { ...baseQuery, limit: 200 },
        expected: { kind: "ok", path: "/audit-logs?limit=200&offset=0" },
      },
      {
        input: { ...baseQuery, limit: 0 },
        expected: { kind: "invalid", reason: "LIMIT_OUT_OF_RANGE" },
      },
      {
        input: { ...baseQuery, limit: -1 },
        expected: { kind: "invalid", reason: "LIMIT_OUT_OF_RANGE" },
      },
      {
        input: { ...baseQuery, limit: 201 },
        expected: { kind: "invalid", reason: "LIMIT_OUT_OF_RANGE" },
      },
      {
        input: { ...baseQuery, limit: 1.5 },
        expected: { kind: "invalid", reason: "LIMIT_OUT_OF_RANGE" },
      },
      {
        input: { ...baseQuery, offset: 0 },
        expected: { kind: "ok", path: "/audit-logs?limit=50&offset=0" },
      },
      {
        input: { ...baseQuery, offset: 400 },
        expected: { kind: "ok", path: "/audit-logs?limit=50&offset=400" },
      },
      {
        input: { ...baseQuery, offset: -1 },
        expected: { kind: "invalid", reason: "OFFSET_NEGATIVE" },
      },
      {
        input: { ...baseQuery, offset: -100 },
        expected: { kind: "invalid", reason: "OFFSET_NEGATIVE" },
      },
      {
        input: { ...baseQuery, offset: 0.5 },
        expected: { kind: "invalid", reason: "OFFSET_NEGATIVE" },
      },
    ];

    for (const testCase of cases) {
      expect(auditLogQueryPath(testCase.input)).toEqual(testCase.expected);
    }
  });
});

describe("audit log next offset", () => {
  it("returns offset plus limit only while more rows remain", () => {
    const cases: Array<{
      input: { offset: number; limit: number; total: number };
      expected: number | null;
    }> = [
      { input: { offset: 0, limit: 50, total: 120 }, expected: 50 },
      { input: { offset: 50, limit: 50, total: 120 }, expected: 100 },
      { input: { offset: 0, limit: 1, total: 2 }, expected: 1 },
      { input: { offset: 100, limit: 50, total: 120 }, expected: null },
      { input: { offset: 50, limit: 50, total: 100 }, expected: null },
      { input: { offset: 0, limit: 50, total: 0 }, expected: null },
      { input: { offset: 1, limit: 1, total: 2 }, expected: null },
    ];

    for (const testCase of cases) {
      expect(auditLogNextOffset(testCase.input)).toBe(testCase.expected);
    }
  });
});

describe("audit log action codes", () => {
  it("lists exactly the 27 audit action codes", () => {
    const expected = [
      "admin.tenant.create",
      "admin.tenant.enter",
      "admin.tenant.owner.create",
      "admin.tenant.update",
      "auth.login.failure",
      "auth.login.success",
      "auth.logout",
      "invitation.accept",
      "invitation.create",
      "question.answer",
      "role.create",
      "role.update",
      "rule.create",
      "rule.update",
      "source.create",
      "source.import",
      "source.update",
      "source.view",
      "spot-support.update",
      "sso.login.failure",
      "sso.login.success",
      "tenant.settings.update",
      "tenant.sso.update",
      "term.create",
      "term.update",
      "user.create",
      "user.update",
    ];

    expect([...auditLogActionCodes].sort()).toEqual([...expected].sort());
  });
});
