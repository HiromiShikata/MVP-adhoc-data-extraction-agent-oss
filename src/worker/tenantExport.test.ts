import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const end = "2026-01-01T00:00:00.000Z";
const now = (days: number) =>
  new Date(Date.parse(end) + days * 86400000).toISOString();
const tenant = (contractEndedAt: string | null) => ({
  id: "tenant-1",
  name: "Example Corp",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
  contractEndedAt,
});
const owner = {
  id: "owner-1",
  tenantId: "tenant-1",
  email: "owner@example.invalid",
  displayName: "Owner",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};
const ownerRole = {
  id: "role-owner",
  tenantId: "tenant-1",
  name: "Owner",
  isOwner: true,
  grants: [{ code: "requests.create-and-view", dataSourceId: null }],
};

const prepared = async (
  contractEndedAt: string | null,
  dependencies = createInMemoryDependencies(),
) => {
  await dependencies.tenants.save(tenant(contractEndedAt));
  await dependencies.users.save({
    ...owner,
    passwordHash: await testPasswordHasher.hashPassword("correct-password"),
  });
  await dependencies.roles.save(ownerRole);
  await dependencies.roles.assign(owner.id, ownerRole.id);
  dependencies.tenantData.exportTables = async () => [
    {
      name: "users",
      columns: ["id", "display_name"],
      rows: [[owner.id, owner.displayName]],
    },
  ];
  return dependencies;
};
const loggedIn = async (
  dependencies: Awaited<ReturnType<typeof prepared>>,
  email = owner.email,
) => {
  const login = await requestJson(
    createWorkerApp(dependencies),
    "/api/auth/login",
    { method: "POST", body: { email, password: "correct-password" } },
  );
  return cookieFrom(login);
};

const parsedTopLevelTriggers = async () => {
  const source = await readFile("wrangler.toml", "utf8");
  let section = "";
  const values: Record<string, string> = {};
  for (const line of source.split("\n")) {
    const sectionMatch = /^\[([^.[\]]+)\]$/.exec(line.trim());
    if (sectionMatch) {
      section = sectionMatch[1] ?? "";
      continue;
    }
    const valueMatch = /^([A-Za-z][A-Za-z0-9_]*)\s*=\s*(.+)$/.exec(line.trim());
    if (section === "triggers" && valueMatch)
      values[valueMatch[1] ?? ""] = valueMatch[2] ?? "";
  }
  return values;
};

describe("tenant export HTTP API", () => {
  const exportRequest = (
    dependencies: Awaited<ReturnType<typeof prepared>>,
    cookie: string,
    path: string,
    method: "GET" | "POST" = "GET",
  ) =>
    requestJson(createWorkerApp(dependencies), path, {
      method,
      headers: { cookie },
    });

  it("returns 404 for an owner when tenant export is disabled", async () => {
    const dependencies = await prepared(null, {
      ...createInMemoryDependencies(),
      tenantExportEnabled: false,
    });
    const cookie = await loggedIn(dependencies);
    expect(
      (await exportRequest(dependencies, cookie, "/api/tenant-exports", "POST"))
        .status,
    ).toBe(404);
    expect(
      (await exportRequest(dependencies, cookie, "/api/tenant-exports")).status,
    ).toBe(404);
  });

  it("creates an export for an owner at the contract boundary and refuses it after 90 days", async () => {
    const cases = [
      { name: "owner at 90 days", endedAt: end, days: 90, status: 201 },
      { name: "owner at 91 days", endedAt: end, days: 91, status: 410 },
      { name: "active contract", endedAt: null, days: 0, status: 201 },
    ] as const;
    for (const testCase of cases) {
      const dependencies = await prepared(testCase.endedAt);
      dependencies.clock.now = () => now(testCase.days);
      const response = await exportRequest(
        dependencies,
        await loggedIn(dependencies),
        "/api/tenant-exports",
        "POST",
      );
      expect(response.status, testCase.name).toBe(testCase.status);
      if (testCase.status === 201) {
        const body = await response.json<{
          export: { status: string; expiresAt: string };
        }>();
        expect(body.export.status).toBe("completed");
        expect(body.export.expiresAt).toBe(now(testCase.days + 90));
      }
    }
  });

  it("lists the export and returns its ZIP file, then refuses the file after its expiry", async () => {
    const dependencies = await prepared(null);
    const cookie = await loggedIn(dependencies);
    const created = await exportRequest(
      dependencies,
      cookie,
      "/api/tenant-exports",
      "POST",
    );
    const { export: createdExport } = await created.json<{
      export: { id: string };
    }>();

    const listed = await exportRequest(
      dependencies,
      cookie,
      "/api/tenant-exports",
    );
    expect(
      (
        await listed.json<{ exports: { id: string; status: string }[] }>()
      ).exports.map((item) => [item.id, item.status]),
    ).toEqual([[createdExport.id, "completed"]]);

    const file = await exportRequest(
      dependencies,
      cookie,
      `/api/tenant-exports/${createdExport.id}/file`,
    );
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/zip");
    const archive = await file.text();
    expect(archive.startsWith("PK\u0003\u0004")).toBe(true);
    expect(archive).toContain("id,display_name\n");

    dependencies.clock.now = () => now(91);
    const laterCookie = await loggedIn(dependencies);
    expect(
      (
        await exportRequest(
          dependencies,
          laterCookie,
          `/api/tenant-exports/${createdExport.id}/file`,
        )
      ).status,
    ).toBe(410);
  });

  it("authorizes tenant export only for roles marked as owners", async () => {
    const ownerDependencies = await prepared(null);
    expect(
      (
        await exportRequest(
          ownerDependencies,
          await loggedIn(ownerDependencies),
          "/api/tenant-exports",
          "POST",
        )
      ).status,
    ).toBe(201);

    const namedOwnerDependencies = await prepared(null);
    await namedOwnerDependencies.roles.save({ ...ownerRole, isOwner: false });
    expect(
      (
        await exportRequest(
          namedOwnerDependencies,
          await loggedIn(namedOwnerDependencies),
          "/api/tenant-exports",
          "POST",
        )
      ).status,
    ).toBe(403);
  });

  it("forbids non-owners and returns 404 for an unknown export", async () => {
    const dependencies = await prepared(null);
    await dependencies.roles.save({
      id: "role-viewer",
      tenantId: "tenant-1",
      name: "Viewer",
      grants: [],
    });
    const restricted = {
      ...owner,
      id: "viewer-1",
      email: "viewer@example.invalid",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    };
    await dependencies.users.save(restricted);
    await dependencies.roles.assign(restricted.id, "role-viewer");
    expect(
      (
        await exportRequest(
          dependencies,
          await loggedIn(dependencies, restricted.email),
          "/api/tenant-exports",
          "POST",
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await exportRequest(
          dependencies,
          await loggedIn(dependencies),
          "/api/tenant-exports/unknown/file",
        )
      ).status,
    ).toBe(404);
  });

  it("declares the daily deletion cron in the top-level triggers section", async () => {
    const triggers = await parsedTopLevelTriggers();
    expect(triggers.crons).toContain('"0 3 * * *"');
  });

  it("keeps the triggers table limited to the cron entries", async () => {
    const source = await readFile("wrangler.toml", "utf8");
    const lines = source.split("\n");
    const triggersIndex = lines.findIndex(
      (line) => line.trim() === "[triggers]",
    );
    const nextTableIndex = lines.findIndex(
      (line, index) => index > triggersIndex && line.trim().startsWith("["),
    );
    const triggerLines = lines
      .slice(triggersIndex + 1, nextTableIndex)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    expect(triggerLines).toEqual(['crons = ["0 1 * * *", "0 3 * * *"]']);
  });
});
