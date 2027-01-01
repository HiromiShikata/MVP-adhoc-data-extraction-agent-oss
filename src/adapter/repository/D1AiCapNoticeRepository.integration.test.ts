import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  resetD1Tables,
  startWorkerdD1Database,
  type WorkerdD1Database,
} from "../sql/WorkerdD1Database.testSupport";
import { D1AiCapNoticeRepository } from "./D1AiCapNoticeRepository";

describe("D1 AI cap notice repository on workerd", { timeout: 30_000 }, () => {
  let workerd: WorkerdD1Database;

  beforeAll(async () => {
    workerd = await startWorkerdD1Database("d1-ai-cap-notice-integration");
  }, 30_000);
  beforeEach(async () => {
    await resetD1Tables(workerd.database);
  }, 30_000);
  afterAll(async () => {
    await workerd.dispose();
  });

  it("claims once per tenant and month and releases a failed claim", async () => {
    await workerd.database
      .prepare(
        "INSERT INTO tenants (id, name, suspended, monthly_ai_cap_usd_micros, show_citations, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "tenant-a",
        "placeholder-name",
        0,
        50000000,
        1,
        "2026-01-01T00:00:00.000Z",
      )
      .run();
    const repository = new D1AiCapNoticeRepository(workerd.database);
    await expect(
      repository.claim({
        tenantId: "tenant-a",
        monthIso: "2026-01-01",
        claimedAt: "2026-01-02T00:00:00.000Z",
      }),
    ).resolves.toBe("claimed");
    await expect(
      repository.claim({
        tenantId: "tenant-a",
        monthIso: "2026-01-01",
        claimedAt: "2026-01-03T00:00:00.000Z",
      }),
    ).resolves.toBe("already_claimed");
    await expect(
      repository.claim({
        tenantId: "tenant-a",
        monthIso: "2026-02-01",
        claimedAt: "2026-02-02T00:00:00.000Z",
      }),
    ).resolves.toBe("claimed");
    await repository.release({ tenantId: "tenant-a", monthIso: "2026-01-01" });
    await expect(
      repository.claim({
        tenantId: "tenant-a",
        monthIso: "2026-01-01",
        claimedAt: "2026-01-04T00:00:00.000Z",
      }),
    ).resolves.toBe("claimed");
  });
});
