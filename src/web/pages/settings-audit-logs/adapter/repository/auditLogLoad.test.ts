import { describe, expect, it, vi } from "vitest";
import type { AuditLogQuery } from "../../../../../domain/audit/auditLogQuery";
import { loadAuditLogPage } from "./auditLogLoad";

const validQuery: AuditLogQuery = {
  from: null,
  to: null,
  action: null,
  limit: 50,
  offset: 0,
};

const response = {
  logs: [
    {
      id: "1",
      tenantId: "t",
      userId: "u",
      action: "role.create",
      detail: "{}",
      occurredAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  limit: 50,
  offset: 0,
  total: 1,
};

describe("loadAuditLogPage", () => {
  it("does not call the API and returns the reason when the query is invalid", async () => {
    const fetchPage = vi.fn();
    const result = await loadAuditLogPage(
      { ...validQuery, limit: 0 },
      fetchPage,
      () => false,
    );
    expect(fetchPage).not.toHaveBeenCalled();
    expect(result).toEqual({
      kind: "invalid",
      error: "表示件数は1から200の範囲で指定してください",
      page: { logs: [], limit: 0, offset: 0, total: 0 },
    });
  });

  it("returns the loaded page when the API succeeds", async () => {
    const fetchPage = vi.fn().mockResolvedValue(response);
    const result = await loadAuditLogPage(validQuery, fetchPage, () => false);
    expect(fetchPage).toHaveBeenCalledWith("/audit-logs?limit=50&offset=0");
    expect(result).toEqual({
      kind: "loaded",
      page: { logs: response.logs, limit: 50, offset: 0, total: 1 },
    });
  });

  it("returns an empty page with the error message when the API fails with an Error", async () => {
    const fetchPage = vi
      .fn()
      .mockRejectedValue(new Error("サーバーでエラーが起きました"));
    const result = await loadAuditLogPage(
      { ...validQuery, offset: 50 },
      fetchPage,
      () => false,
    );
    expect(result).toEqual({
      kind: "failed",
      error: "サーバーでエラーが起きました",
      page: { logs: [], limit: 50, offset: 50, total: 0 },
    });
  });

  it("uses the fixed message when the API fails with a non-Error value", async () => {
    const fetchPage = vi.fn().mockRejectedValue("network down");
    const result = await loadAuditLogPage(validQuery, fetchPage, () => false);
    expect(result.kind).toBe("failed");
    expect(result).toMatchObject({
      error: "監査ログを取得できませんでした",
    });
  });

  it("discards a response that arrives after the request was cancelled", async () => {
    let cancelled = false;
    const fetchPage = vi.fn().mockImplementation(async () => {
      cancelled = true;
      return response;
    });
    const result = await loadAuditLogPage(
      validQuery,
      fetchPage,
      () => cancelled,
    );
    expect(result).toEqual({ kind: "cancelled" });
  });

  it("discards a failure that arrives after the request was cancelled", async () => {
    let cancelled = false;
    const fetchPage = vi.fn().mockImplementation(async () => {
      cancelled = true;
      throw new Error("失敗");
    });
    const result = await loadAuditLogPage(
      validQuery,
      fetchPage,
      () => cancelled,
    );
    expect(result).toEqual({ kind: "cancelled" });
  });
});
