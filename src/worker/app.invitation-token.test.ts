import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import { createInMemoryDependencies, requestJson } from "./app.testSupport";

const tenant = {
  id: "tenant-1",
  name: "Test tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};

const sha256TokenHash = (token: string) =>
  `sha256:${createHash("sha256").update(token).digest("hex")}`;

const prepared = async () => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({
    id: "invitee",
    tenantId: tenant.id,
    email: "invitee@example.invalid",
    displayName: "Invitee",
    passwordHash: null,
    isSuperAdmin: false,
    suspended: false,
  });
  return dependencies;
};

describe("invitation token routes", () => {
  it("accepts only the raw new-format token and leaves the password unchanged for its stored value", async () => {
    const dependencies = await prepared();
    const rawToken = "new-format-raw-token";
    await dependencies.accountInvitations.save({
      id: "invitation-1",
      tenantId: tenant.id,
      userId: "invitee",
      tokenHash: sha256TokenHash(rawToken),
      expiresAt: "2999-01-01T00:00:00.000Z",
      usedAt: null,
    });
    const storedValue = sha256TokenHash(rawToken);
    const app = createWorkerApp(dependencies);

    expect(
      (await requestJson(app, `/api/invitations/${storedValue}`)).status,
    ).toBe(404);
    const rejectedAccept = await requestJson(
      app,
      `/api/invitations/${storedValue}/accept`,
      { method: "POST", body: { password: "must-not-be-set" } },
    );
    expect(rejectedAccept.status).toBeGreaterThanOrEqual(400);
    expect(rejectedAccept.status).toBeLessThan(500);
    expect(
      (await dependencies.users.findById("invitee"))?.passwordHash,
    ).toBeNull();

    const lookup = await requestJson(app, `/api/invitations/${rawToken}`);
    expect(lookup.status).toBe(200);
    expect((await lookup.json<{ email: string }>()).email).toBe(
      "invitee@example.invalid",
    );
  });

  it("does not expose an expired old-format invitation", async () => {
    const dependencies = await prepared();
    const rawToken = "expired-old-format-token";
    await dependencies.accountInvitations.save({
      id: "expired-invitation",
      tenantId: tenant.id,
      userId: "invitee",
      tokenHash: await testPasswordHasher.hashPassword(rawToken),
      expiresAt: "2000-01-01T00:00:00.000Z",
      usedAt: null,
    });

    expect(
      (
        await requestJson(
          createWorkerApp(dependencies),
          `/api/invitations/${rawToken}`,
        )
      ).status,
    ).toBe(404);
  });
});
