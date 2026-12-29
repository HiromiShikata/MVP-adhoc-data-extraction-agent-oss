import { beforeEach, describe } from "vitest";
import { createInMemoryD1Database } from "../sql/InMemoryD1Database.testSupport";
import { defineD1TwoFactorRepositoryCases } from "./D1TwoFactorRepository.cases.testSupport";

describe("D1TwoFactorRepository in memory", () => {
  let database: D1Database;
  beforeEach(async () => {
    database = await createInMemoryD1Database();
  });
  defineD1TwoFactorRepositoryCases(() => database);
});
