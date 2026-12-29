import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import {
  resetD1Tables,
  startWorkerdD1Database,
  type WorkerdD1Database,
} from "../sql/WorkerdD1Database.testSupport";
import { defineD1TwoFactorRepositoryCases } from "./D1TwoFactorRepository.cases.testSupport";

describe("D1TwoFactorRepository on workerd", { timeout: 30_000 }, () => {
  let workerd: WorkerdD1Database;
  beforeAll(async () => {
    workerd = await startWorkerdD1Database(
      "d1-two-factor-repository-integration",
    );
  }, 30_000);
  beforeEach(async () => {
    await resetD1Tables(workerd.database);
  }, 30_000);
  afterAll(async () => {
    await workerd.dispose();
  });
  defineD1TwoFactorRepositoryCases(() => workerd.database);
});
