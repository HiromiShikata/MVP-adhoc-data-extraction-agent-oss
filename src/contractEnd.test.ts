import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("contract-end deployment scripts", () => {
  it("applies each environment's D1 migrations before deploying the Worker (C1)", async () => {
    const packageJson = JSON.parse(
      await readFile(new URL("../package.json", import.meta.url), "utf8"),
    ) as { scripts: Record<string, string> };

    for (const environment of ["staging", "production"]) {
      const deployScript = packageJson.scripts[`deploy:${environment}`];
      const migrationCommand = `npm run db:migrate:${environment}`;
      const migrationPosition = deployScript.indexOf(migrationCommand);
      const deployPosition = deployScript.indexOf("wrangler deploy");

      expect(
        migrationPosition,
        `${environment} migration command`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        deployPosition,
        `${environment} deploy command`,
      ).toBeGreaterThanOrEqual(0);
      expect(migrationPosition, `${environment} command order`).toBeLessThan(
        deployPosition,
      );
    }
  });
});
