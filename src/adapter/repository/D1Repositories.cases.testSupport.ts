import { expect, it } from "vitest";
import { D1AuditLogRepository } from "./D1AuditLogRepository";
import { D1DataSourceRepository } from "./D1DataSourceRepository";
import { D1QuestionRepository } from "./D1QuestionRepository";
import { D1SessionRepository } from "./D1SessionRepository";
import { D1UserRepository } from "./D1UserRepository";

export const defineD1RepositoryCases = (getDatabase: () => D1Database) => {
  it("persists users, sessions, questions, answers, and scoped data sources after applying the repository migration", async () => {
    const database = getDatabase();
    const users = new D1UserRepository(database);
    const sessions = new D1SessionRepository(database);
    const questions = new D1QuestionRepository(database);
    const sources = new D1DataSourceRepository(database);
    await database
      .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind("tenant-a", "A", "2026-01-01T00:00:00.000Z")
      .run();
    await users.save({
      id: "user-a",
      tenantId: "tenant-a",
      email: "a@example.invalid",
      displayName: "A",
      passwordHash: "hash",
      isSuperAdmin: false,
      suspended: false,
    });
    await sessions.save("token-hash", "user-a", "2099-01-01T00:00:00.000Z");
    await sources.save({
      id: "source-a",
      tenantId: "tenant-a",
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await questions.save({
      id: "question-a",
      tenantId: "tenant-a",
      userId: "user-a",
      text: "List stores",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await questions.saveAnswer({
      questionId: "question-a",
      columns: ["store_name"],
      definitions: ["store_name: name"],
      rows: [{ store_name: "Fixture Store A" }],
      sqlText: "SELECT store_name FROM imported_rows",
      costUsdMicros: 1,
      createdAt: "2026-01-01T00:00:01.000Z",
    });
    await expect(users.findByEmail("a@example.invalid")).resolves.toMatchObject(
      { id: "user-a", tenantId: "tenant-a" },
    );
    await expect(sessions.findUserIdByTokenHash("token-hash")).resolves.toBe(
      "user-a",
    );
    await expect(
      questions.findAnswerByQuestionId("question-a"),
    ).resolves.toMatchObject({ rows: [{ store_name: "Fixture Store A" }] });
    await expect(sources.listByTenant("tenant-a")).resolves.toEqual([
      {
        id: "source-a",
        tenantId: "tenant-a",
        name: "Stores",
        sourceUrl: "https://www.example-brand.test/store-a/",
        stopped: false,
        urls: [],
      },
    ]);
    await expect(sources.listByTenant("tenant-b")).resolves.toEqual([]);
  });

  it("lists audit logs with tenant, period, action, ordering, and pagination filters", async () => {
    const database = getDatabase();
    await database
      .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind("tenant-a", "A", "2026-01-01T00:00:00.000Z")
      .run();
    await database
      .prepare(
        "INSERT INTO audit_logs (id, tenant_id, user_id, action, detail, occurred_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "log-a",
        "tenant-a",
        "user-a",
        "source.update",
        "a",
        "2026-01-03T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO audit_logs (id, tenant_id, user_id, action, detail, occurred_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "log-b",
        "tenant-a",
        "user-a",
        "role.update",
        "b",
        "2026-01-02T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO audit_logs (id, tenant_id, user_id, action, detail, occurred_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "log-c",
        "tenant-a",
        "user-a",
        "source.update",
        "c",
        "2025-12-31T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO audit_logs (id, tenant_id, user_id, action, detail, occurred_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "log-other",
        "tenant-b",
        "user-b",
        "source.update",
        "other",
        "2026-01-04T00:00:00.000Z",
      )
      .run();

    const repository = new D1AuditLogRepository(database);
    const listByTenant = (
      repository as unknown as {
        listByTenant: (
          tenantId: string,
          filters: {
            from: string | null;
            to: string | null;
            actions: string[];
            limit: number;
            offset: number;
          },
        ) => Promise<{
          records: {
            id: string;
            tenantId: string | null;
            action: string;
            occurredAt: string;
          }[];
          total: number;
        }>;
      }
    ).listByTenant;
    await expect(
      listByTenant.call(repository, "tenant-a", {
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-01-03T00:00:00.000Z",
        actions: ["source.update"],
        limit: 1,
        offset: 0,
      }),
    ).resolves.toEqual({
      records: [
        {
          id: "log-a",
          tenantId: "tenant-a",
          userId: "user-a",
          action: "source.update",
          detail: "a",
          occurredAt: "2026-01-03T00:00:00.000Z",
        },
      ],
      total: 1,
    });
  });
  it("lists data sources of every tenant with their urls, and returns a source saved without urls with an empty urls list", async () => {
    const database = getDatabase();

    const sources = new D1DataSourceRepository(database);
    for (const [id, name] of [
      ["tenant-a", "A"],
      ["tenant-b", "B"],
    ] as const) {
      await database
        .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
        .bind(id, name, "2026-01-01T00:00:00.000Z")
        .run();
    }
    await sources.save({
      id: "source-a",
      tenantId: "tenant-a",
      name: "Stores A",
      sourceUrl: "https://www.example.com/a/",
      stopped: false,
      urls: ["https://www.example.com/a/1", "https://www.example.com/a/2"],
    });
    await sources.save({
      id: "source-b",
      tenantId: "tenant-b",
      name: "Stores B",
      sourceUrl: "https://www.example.org/b/",
      stopped: true,
      urls: ["https://www.example.org/b/1"],
    });
    await sources.save({
      id: "source-no-urls",
      tenantId: "tenant-a",
      name: "No urls",
      sourceUrl: "https://www.example.net/c/",
      stopped: false,
    });

    const listed = await sources.listAll();
    const byId = new Map(listed.map((source) => [source.id, source]));
    expect(listed).toHaveLength(3);
    expect(byId.get("source-a")).toEqual({
      id: "source-a",
      tenantId: "tenant-a",
      name: "Stores A",
      sourceUrl: "https://www.example.com/a/",
      stopped: false,
      urls: ["https://www.example.com/a/1", "https://www.example.com/a/2"],
    });
    expect(byId.get("source-b")).toEqual({
      id: "source-b",
      tenantId: "tenant-b",
      name: "Stores B",
      sourceUrl: "https://www.example.org/b/",
      stopped: true,
      urls: ["https://www.example.org/b/1"],
    });
    expect(byId.get("source-no-urls")).toEqual({
      id: "source-no-urls",
      tenantId: "tenant-a",
      name: "No urls",
      sourceUrl: "https://www.example.net/c/",
      stopped: false,
      urls: [],
    });
  });
};
