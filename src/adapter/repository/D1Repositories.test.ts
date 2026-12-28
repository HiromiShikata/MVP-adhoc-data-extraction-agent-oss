import { beforeEach, describe } from "vitest";
import { createInMemoryD1Database } from "../sql/InMemoryD1Database.testSupport";
import { defineD1RepositoryCases } from "./D1Repositories.cases.testSupport";

describe("D1 repositories in memory", () => {
  let database: D1Database;
  beforeEach(async () => {
    database = await createInMemoryD1Database();
  });
  defineD1RepositoryCases(() => database);
});
