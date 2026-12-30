import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "web/**/*.test.ts", "src/**/*.test.tsx"],
    exclude: ["e2e/**", "src/**/*.integration.test.ts"],
    environment: "node",
  },
});
