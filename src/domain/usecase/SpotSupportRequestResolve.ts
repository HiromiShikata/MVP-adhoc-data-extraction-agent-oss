import type { SpotSupportRequestRepository } from "./adapter-interface/repository/SpotSupportRequestRepository";

type ResolveInput = {
  tenantId: string;
  spotRequestId: string;
  resolutionNote: string;
};
type ResolveResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "other_tenant" | "already_resolved" };

export const resolveSpotSupportRequest = async (
  dependencies: { spotRequests: SpotSupportRequestRepository },
  input: ResolveInput,
): Promise<ResolveResult> => {
  const request = await dependencies.spotRequests.findById(input.spotRequestId);
  if (!request) return { ok: false, reason: "not_found" };
  if (request.tenantId !== input.tenantId)
    return { ok: false, reason: "other_tenant" };
  if (request.status === "resolved")
    return { ok: false, reason: "already_resolved" };
  await dependencies.spotRequests.save({
    ...request,
    status: "resolved",
  });
  return { ok: true };
};
