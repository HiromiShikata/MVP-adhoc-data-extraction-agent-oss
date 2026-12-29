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
  grants: [
    { code: "data-sources.manage", dataSourceId: null },
    { code: "imports.run", dataSourceId: null },
  ],
};

describe("source URL generalization flag-off behavior", () => {
  it.each([
    [undefined, "missing"],
    ["", "empty"],
    ["false", "false"],
    ["TRUE", "uppercase true"],
    ["1", "one"],
  ] as const)(
    "rejects generic source hosts when the flag is %s (%s)",
    async (flagValue) => {
      const dependencies = createInMemoryDependencies();
      await dependencies.tenants.save(tenant);
      await dependencies.users.save({
        ...owner,
        passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      });
      await dependencies.roles.save(role);
      await dependencies.roles.assign(owner.id, role.id);
      const login = await requestJson(
        createWorkerApp(dependencies),
        "/api/auth/login",
        {
          method: "POST",
          body: { email: owner.email, password: "correct-password" },
        },
      );
      const response = await requestJson(
        createWorkerApp(dependencies, {
          DATA_SOURCE_GENERALIZATION_ENABLED: flagValue,
        }),
        "/api/sources",
        {
          method: "POST",
          headers: { cookie: cookieFrom(login) },
          body: { name: "Generic", urls: ["https://example.com/stores"] },
        },
      );

      expect(response.status).toBe(400);
      expect(dependencies.state.dataSources).toEqual([]);
    },
  );

  it.each([
    { flagValue: undefined, state: "OFF", expectedStatus: 201 },
    { flagValue: "true", state: "ON", expectedStatus: 400 },
  ] as const)(
    "drops non-matching import URLs in the $state state",
    async ({ flagValue, expectedStatus }) => {
      const dependencies = createInMemoryDependencies();
      await dependencies.tenants.save(tenant);
      await dependencies.users.save({
        ...owner,
        passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      });
      await dependencies.roles.save(role);
      await dependencies.roles.assign(owner.id, role.id);
      await dependencies.dataSources.save({
        id: "source-1",
        tenantId: tenant.id,
        name: "Stores",
        sourceUrl: "https://www.example-brand.test/stores/",
        stopped: false,
      });
      const fetchedUrls: string[] = [];
      dependencies.importPage.fetchPage = async (url) => {
        fetchedUrls.push(url);
        return `<script type="application/ld+json">{"@type":"ExerciseGym","name":"Test store"}</script>`;
      };
      const login = await requestJson(
        createWorkerApp(dependencies),
        "/api/auth/login",
        {
          method: "POST",
          body: { email: owner.email, password: "correct-password" },
        },
      );
      const response = await requestJson(
        createWorkerApp(dependencies, {
          DATA_SOURCE_GENERALIZATION_ENABLED: flagValue,
        }),
        "/api/sources/source-1/imports",
        {
          method: "POST",
          headers: { cookie: cookieFrom(login) },
          body: {
            urls: [
              "https://www.example-brand.test/stores/",
              "http://www.example-brand.test/not-https/",
              "https://example.com/not-listed/",
            ],
          },
        },
      );

      expect(response.status).toBe(expectedStatus);
      if (flagValue === undefined) {
        expect(fetchedUrls).toEqual(["https://www.example-brand.test/stores/"]);
      } else {
        expect(fetchedUrls).toEqual([]);
        const body = await response.json<{ error: { code: string } }>();
        expect(body.error.code).toBe("INVALID_SOURCE_URL");
      }
    },
  );
});
