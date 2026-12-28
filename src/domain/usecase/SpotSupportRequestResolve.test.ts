import { describe, expect, it } from "vitest";
import type {
  SpotSupportRequestRecord,
  SpotSupportRequestRepository,
} from "./adapter-interface/repository/SpotSupportRequestRepository";
import { resolveSpotSupportRequest } from "./SpotSupportRequestResolve";

class InMemorySpotSupportRequestRepository
  implements SpotSupportRequestRepository
{
  readonly requests: SpotSupportRequestRecord[];
  readonly savedRequests: SpotSupportRequestRecord[] = [];
  constructor(requests: SpotSupportRequestRecord[]) {
    this.requests = requests;
  }
  async save(request: SpotSupportRequestRecord) {
    this.savedRequests.push(request);
    const index = this.requests.findIndex((item) => item.id === request.id);
    if (index >= 0) this.requests[index] = request;
  }
  async findById(id: string) {
    return this.requests.find((request) => request.id === id) ?? null;
  }
}

const requestFixture = (
  overrides: Partial<SpotSupportRequestRecord> = {},
): SpotSupportRequestRecord => ({
  id: "request-1",
  tenantId: "tenant-1",
  questionId: "question-1",
  reason: "Need help",
  status: "open",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("resolveSpotSupportRequest", () => {
  it("returns the expected failure for missing, cross-tenant, and resolved requests", async () => {
    const cases = [
      { requests: [], reason: "not_found" },
      {
        requests: [requestFixture({ tenantId: "tenant-2" })],
        reason: "other_tenant",
      },
      {
        requests: [requestFixture({ status: "resolved" })],
        reason: "already_resolved",
      },
    ] as const;
    for (const testCase of cases) {
      const result = await resolveSpotSupportRequest(
        {
          spotRequests: new InMemorySpotSupportRequestRepository(
            testCase.requests,
          ),
        },
        {
          tenantId: "tenant-1",
          spotRequestId: "request-1",
          resolutionNote: "Resolved",
        },
      );
      expect(result).toEqual({ ok: false, reason: testCase.reason });
    }
  });

  it("saves an open request as resolved", async () => {
    const spotRequests = new InMemorySpotSupportRequestRepository([
      requestFixture(),
    ]);
    const result = await resolveSpotSupportRequest(
      { spotRequests },
      {
        tenantId: "tenant-1",
        spotRequestId: "request-1",
        resolutionNote: "Resolved by support",
      },
    );
    expect(result).toEqual({ ok: true });
    expect(spotRequests.savedRequests).toEqual([
      expect.objectContaining({ id: "request-1", status: "resolved" }),
    ]);
  });
});
