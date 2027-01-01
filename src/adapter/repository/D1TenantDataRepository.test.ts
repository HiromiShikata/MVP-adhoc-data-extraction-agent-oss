import { beforeEach, describe } from "vitest";
import { createInMemoryD1Database } from "../sql/InMemoryD1Database.testSupport";
import { defineD1TenantDataRepositoryCases } from "./D1TenantDataRepository.cases.testSupport";

describe("D1 tenant data repository in memory", () => {
  let database: D1Database;
  beforeEach(async () => {
    database = await createInMemoryD1Database();
  });
  defineD1TenantDataRepositoryCases(() => database);
});
