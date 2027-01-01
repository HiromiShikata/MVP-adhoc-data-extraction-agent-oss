import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const tenant = {
  id: "tenant-1",
  name: "Test tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const owner = {
  id: "owner-1",
  tenantId: tenant.id,
  email: "owner@example.invalid",
  displayName: "Owner",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};
const role = {
  id: "role-owner",
  tenantId: tenant.id,
  name: "Owner",
  grants: [{ code: "data-sources.manage", dataSourceId: null }],
};

type FlagValue = string | undefined;

const prepared = async () => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({
    ...owner,
    passwordHash: await testPasswordHasher.hashPassword("correct-password"),
  });
  await dependencies.roles.save(role);
  await dependencies.roles.assign(owner.id, role.id);
  return dependencies;
};

const loggedIn = async (
  dependencies: Awaited<ReturnType<typeof prepared>>,
): Promise<string> => {
  const response = await requestJson(
    createWorkerApp(dependencies),
    "/api/auth/login",
    {
      method: "POST",
      body: { email: owner.email, password: "correct-password" },
    },
  );
  return cookieFrom(response);
};

const appWithFlag = (
  dependencies: Awaited<ReturnType<typeof prepared>>,
  flagValue: FlagValue,
) =>
  createWorkerApp(
    flagValue === "true"
      ? { ...dependencies, allowedImportHosts: [] }
      : dependencies,
    { DATA_SOURCE_GENERALIZATION_ENABLED: flagValue },
  );

const errorCodeOf = async (response: { json: <T>() => Promise<T> }) =>
  ((await response.json()) as { error: { code: string } }).error.code;

describe("source URL generalization feature flag", () => {
  it("keeps generic hosts OFF when no environment is provided", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: { name: "Generic", urls: ["https://example.com/stores"] },
      },
    );

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe("INVALID_SOURCE_URL");
  });

  it.each([
    [undefined, "missing"],
    ["false", "false"],
    ["TRUE", "uppercase true"],
    ["1", "one"],
  ] as const)("keeps generic hosts OFF for %s (%s)", async (flagValue) => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      appWithFlag(dependencies, flagValue),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: { name: "Generic", urls: ["https://example.com/stores"] },
      },
    );

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe("INVALID_SOURCE_URL");
    expect(dependencies.state.dataSources).toEqual([]);
  });

  it("accepts the Example Brand host while the flag is OFF", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      appWithFlag(dependencies, undefined),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: {
          name: "Example Brand",
          urls: ["https://www.example-brand.test/stores"],
        },
      },
    );

    expect(response.status).toBe(201);
    expect(dependencies.state.dataSources).toHaveLength(1);
  });

  it("accepts a generic host while the flag is exactly true", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      appWithFlag(dependencies, "true"),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: { name: "Generic", urls: ["https://example.com/stores"] },
      },
    );

    expect(response.status).toBe(201);
    expect(dependencies.state.dataSources).toHaveLength(1);
  });

  it("refuses a generalized PATCH that would leave the source without a URL", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const created = await requestJson(
      appWithFlag(dependencies, undefined),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: {
          name: "Example Brand",
          urls: ["https://www.example-brand.test/stores"],
        },
      },
    );
    expect(created.status).toBe(201);
    const sourceId = dependencies.state.dataSources[0]?.id;

    const response = await requestJson(
      appWithFlag(dependencies, "true"),
      `/api/sources/${sourceId}`,
      {
        method: "PATCH",
        headers: { cookie },
        body: { urls: [] },
      },
    );

    expect(response.status).toBe(400);
    expect(await errorCodeOf(response)).toBe("INVALID_SOURCE_URL");
    expect(dependencies.state.dataSources[0]?.urls).toEqual([
      "https://www.example-brand.test/stores",
    ]);
  });

  it("audits the source URLs that a PATCH changes while the flag is true", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const created = await requestJson(
      appWithFlag(dependencies, undefined),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: {
          name: "Example Brand",
          urls: ["https://www.example-brand.test/stores"],
        },
      },
    );
    expect(created.status).toBe(201);
    const sourceId = dependencies.state.dataSources[0]?.id;

    const response = await requestJson(
      appWithFlag(dependencies, "true"),
      `/api/sources/${sourceId}`,
      {
        method: "PATCH",
        headers: { cookie },
        body: { urls: ["https://www.example-brand.org/stores"] },
      },
    );

    expect(response.status).toBe(200);
    const audit = dependencies.state.auditLogs.find(
      (record) => record.action === "source.update",
    );
    expect(JSON.parse(audit?.detail ?? "null")).toEqual({
      targetType: "data_source",
      targetId: sourceId,
      changes: {
        sourceUrl: {
          before: "https://www.example-brand.test/stores",
          after: "https://www.example-brand.org/stores",
        },
        urls: {
          before: ["https://www.example-brand.test/stores"],
          after: ["https://www.example-brand.org/stores"],
        },
      },
    });
  });

  it("narrows generic sources to the listed hosts while the flag is true and the list is set", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const app = createWorkerApp(dependencies, {
      DATA_SOURCE_GENERALIZATION_ENABLED: "true",
    });

    const unlisted = await requestJson(app, "/api/sources", {
      method: "POST",
      headers: { cookie },
      body: { name: "Unlisted", urls: ["https://example.com/stores"] },
    });
    expect(unlisted.status).toBe(400);
    expect(await errorCodeOf(unlisted)).toBe("INVALID_SOURCE_URL");

    const listed = await requestJson(app, "/api/sources", {
      method: "POST",
      headers: { cookie },
      body: {
        name: "Listed",
        urls: ["https://www.example-brand.test/stores"],
      },
    });
    expect(listed.status).toBe(201);
    expect(dependencies.state.dataSources).toHaveLength(1);
  });

  it.each([
    [undefined, "missing"],
    ["true", "true"],
  ] as const)("rejects unsafe URLs in %s state (%s)", async (flagValue) => {
    const rejectedUrls = [
      "http://127.0.0.1/",
      "https://localhost/",
      "https://user:secret@example.com/stores",
    ];
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);

    for (const sourceUrl of rejectedUrls) {
      const response = await requestJson(
        appWithFlag(dependencies, flagValue),
        "/api/sources",
        {
          method: "POST",
          headers: { cookie },
          body: { name: "Rejected", urls: [sourceUrl] },
        },
      );

      expect(response.status, sourceUrl).toBe(400);
      expect(await errorCodeOf(response), sourceUrl).toBe("INVALID_SOURCE_URL");
    }

    expect(dependencies.state.dataSources).toEqual([]);
  });

  it.each([
    [undefined, "OFF"],
    ["true", "ON"],
  ] as const)("applies the flag to PATCH in %s state", async (flagValue) => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const created = await requestJson(
      appWithFlag(dependencies, undefined),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: {
          name: "Example Brand",
          urls: ["https://www.example-brand.test/stores"],
        },
      },
    );
    expect(created.status).toBe(201);
    const sourceId = dependencies.state.dataSources[0]?.id;

    const response = await requestJson(
      appWithFlag(dependencies, flagValue),
      `/api/sources/${sourceId}`,
      {
        method: "PATCH",
        headers: { cookie },
        body: { urls: ["https://example.com/stores"] },
      },
    );

    expect(response.status).toBe(200);
    if (flagValue === "true") {
      expect(dependencies.state.dataSources[0]?.sourceUrl).toBe(
        "https://example.com/stores",
      );
    } else {
      expect(dependencies.state.dataSources[0]?.sourceUrl).toBe(
        "https://www.example-brand.test/stores",
      );
    }
  });
});

describe("source URL registration resolves the host name while the flag is true", () => {
  it.each([
    ["loopback", ["127.0.0.1"], 400],
    ["100.64.0.0/10", ["100.64.1.1"], 400],
    ["a private address among public ones", ["93.184.216.34", "10.0.0.7"], 400],
    ["no address", [], 400],
    ["a public address", ["93.184.216.34"], 201],
  ])(
    "answers %s with status %i when the host name resolves to it",
    async (_description, addresses, status) => {
      const dependencies = await prepared();
      const cookie = await loggedIn(dependencies);
      const app = createWorkerApp(
        {
          ...dependencies,
          allowedImportHosts: [],
          hostResolver: { resolve: async () => addresses },
        },
        { DATA_SOURCE_GENERALIZATION_ENABLED: "true" },
      );

      const response = await requestJson(app, "/api/sources", {
        method: "POST",
        headers: { cookie },
        body: { name: "Resolved", urls: ["https://stores.example.com/a"] },
      });
      expect(response.status).toBe(status);
      if (status === 400)
        expect(await errorCodeOf(response)).toBe("INVALID_SOURCE_URL");
    },
  );
});

describe("source URL update resolves the host name while the flag is true", () => {
  it.each([
    ["loopback", ["127.0.0.1"], 400],
    ["100.64.0.0/10", ["100.64.1.1"], 400],
    ["no address", [], 400],
    ["a public address", ["93.184.216.34"], 200],
  ])(
    "answers a PATCH with status %i when the new host name resolves to %s",
    async (_description, addresses, status) => {
      const dependencies = await prepared();
      const cookie = await loggedIn(dependencies);
      const created = await requestJson(
        appWithFlag(dependencies, undefined),
        "/api/sources",
        {
          method: "POST",
          headers: { cookie },
          body: {
            name: "Example Brand",
            urls: ["https://www.example-brand.test/stores"],
          },
        },
      );
      expect(created.status).toBe(201);
      const sourceId = dependencies.state.dataSources[0]?.id;
      const app = createWorkerApp(
        {
          ...dependencies,
          allowedImportHosts: [],
          hostResolver: { resolve: async () => addresses },
        },
        { DATA_SOURCE_GENERALIZATION_ENABLED: "true" },
      );

      const response = await requestJson(app, `/api/sources/${sourceId}`, {
        method: "PATCH",
        headers: { cookie },
        body: { urls: ["https://stores.example.com/b"] },
      });
      expect(response.status).toBe(status);
      if (status === 400)
        expect(await errorCodeOf(response)).toBe("INVALID_SOURCE_URL");
    },
  );
});
