import { describe, expect, it } from "vitest";
import { createInMemoryD1Database } from "../adapter/sql/InMemoryD1Database.testSupport";
import type { RateLimitBinding } from "./app";
import { dependencies } from "./index";

const environmentWith = async (value?: string) => ({
  DB: await createInMemoryD1Database(),
  AI: {} as Ai,
  FILES: {} as R2Bucket,
  ...(value === undefined
    ? {}
    : { ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT: value }),
});

describe("entry rate limit local development flag", () => {
  it.each([
    { value: "true", expected: true },
    { value: undefined, expected: false },
    { value: "false", expected: false },
    { value: "1", expected: false },
    { value: "TRUE", expected: false },
  ])(
    "sets allowUnlimitedEntryForLocalDevelopment to $expected for $value",
    async ({ value, expected }) => {
      const composed = dependencies(await environmentWith(value));

      if (expected) {
        expect(composed.allowUnlimitedEntryForLocalDevelopment).toBe(true);
      } else {
        expect(composed.allowUnlimitedEntryForLocalDevelopment).not.toBe(true);
      }
    },
  );

  it("composes the provided rate limit bindings", async () => {
    const ipAndEmail: RateLimitBinding = {
      limit: async (_input) => ({ success: true }),
    };
    const ip: RateLimitBinding = {
      limit: async (_input) => ({ success: true }),
    };
    const environment = {
      ...(await environmentWith()),
      RATE_LIMIT_IP_AND_EMAIL: ipAndEmail,
      RATE_LIMIT_IP: ip,
    };

    const composed = dependencies(environment);

    expect(composed.entryRateLimit).toEqual({ ipAndEmail, ip });
  });
});
