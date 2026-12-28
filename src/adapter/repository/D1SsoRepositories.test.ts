import { beforeEach, describe } from "vitest";
import { createInMemoryD1Database } from "../sql/InMemoryD1Database.testSupport";
import { defineD1SsoRepositoryCases } from "./D1SsoRepositories.cases.testSupport";

describe("D1 SSO repositories in memory", () => {
  let database: D1Database;
  beforeEach(async () => {
    database = await createInMemoryD1Database();
  });
  defineD1SsoRepositoryCases(() => database);
});
