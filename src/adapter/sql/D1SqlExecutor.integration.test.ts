import { afterAll, beforeAll, beforeEach, describe } from "vitest";
import { defineD1SqlExecutorCases } from "./D1SqlExecutor.cases.testSupport";
import {
  resetD1Tables,
  startWorkerdD1Database,
  type WorkerdD1Database,
} from "./WorkerdD1Database.testSupport";

describe("D1 SQL executor on workerd", { timeout: 30_000 }, () => {
  let workerd: WorkerdD1Database;
  beforeAll(async () => {
    workerd = await startWorkerdD1Database("d1-sql-executor-integration");
  }, 30_000);
  beforeEach(async () => {
    await resetD1Tables(workerd.database);
  }, 30_000);
  afterAll(async () => {
    await workerd.dispose();
  });
  defineD1SqlExecutorCases(() => workerd.database);
});
