import { beforeEach, describe } from "vitest";
import { createInMemoryD1Database } from "../sql/InMemoryD1Database.testSupport";
import { defineD1TenantExportRepositoryCases } from "./D1TenantExportRepository.cases.testSupport";

describe("D1 tenant export repository in memory", () => {
  let database: D1Database;
  beforeEach(async () => {
    database = await createInMemoryD1Database();
  });
  defineD1TenantExportRepositoryCases(() => database);
});
