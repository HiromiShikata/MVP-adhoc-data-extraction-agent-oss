import { describe, expect, it, vi } from "vitest";
import viteConfig from "../vite.config";

describe("Vite two-factor configuration", () => {
  it.each([
    ["production", undefined, '"false"'],
    ["staging", undefined, '"false"'],
    ["production", "true", '"true"'],
    ["staging", "true", '"true"'],
  ])(
    "defines the feature flag for %s mode with %s environment value",
    (mode, envValue, expected) => {
      try {
        if (envValue === undefined) vi.unstubAllEnvs();
        else vi.stubEnv("VITE_TWO_FACTOR_ENABLED", envValue);
        const config = (
          viteConfig as unknown as (options: { mode: string }) => {
            define?: Record<string, unknown>;
          }
        )({ mode });
        expect(config.define?.["import.meta.env.VITE_TWO_FACTOR_ENABLED"]).toBe(
          expected,
        );
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});
