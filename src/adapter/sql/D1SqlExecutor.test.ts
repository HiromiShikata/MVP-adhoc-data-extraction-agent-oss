import { beforeEach, describe } from "vitest";
import { defineD1SqlExecutorCases } from "./D1SqlExecutor.cases.testSupport";
import { createInMemoryD1Database } from "./InMemoryD1Database.testSupport";

describe("D1 SQL executor in memory", () => {
  let database: D1Database;
  beforeEach(async () => {
    database = await createInMemoryD1Database();
  });
  defineD1SqlExecutorCases(() => database);
});
