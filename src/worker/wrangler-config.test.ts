import path from "node:path";
import { describe, expect, it } from "vitest";
import { unstable_readConfig } from "wrangler";

const configPath = path.resolve(import.meta.dirname, "../../wrangler.toml");

const readConfigFor = async (environment?: string) =>
  unstable_readConfig({
    config: configPath,
    ...(environment === undefined ? {} : { env: environment }),
  });

const expectedRateLimits = [
  { name: "RATE_LIMIT_IP_AND_EMAIL", limit: 10, period: 60 },
  { name: "RATE_LIMIT_IP", limit: 60, period: 60 },
];

describe("Wrangler rate limit configuration", () => {
  it.each([
    { name: "top-level", environment: undefined },
    { name: "env.staging", environment: "staging" },
  ])("declares both entry rate limits in $name", async ({ environment }) => {
    const config = await readConfigFor(environment);

    expect(config.ratelimits).toHaveLength(expectedRateLimits.length);
    expect(
      config.ratelimits.map(({ name, simple }) => ({
        name,
        limit: simple.limit,
        period: simple.period,
      })),
    ).toEqual(expectedRateLimits);
    for (const rateLimit of config.ratelimits)
      expect(rateLimit.namespace_id).toMatch(/^[1-9][0-9]*$/);
    expect(config.vars).not.toHaveProperty(
      "ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT",
    );
  });
});
