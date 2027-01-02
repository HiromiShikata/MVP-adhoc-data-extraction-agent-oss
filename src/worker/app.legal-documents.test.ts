import { describe, expect, it } from "vitest";
import { createWorkerApp } from "./app";
import { createInMemoryDependencies, requestJson } from "./app.testSupport";

describe("GET /api/legal-documents/effective-date", () => {
  it.each([
    { name: "setting unset", legalEffectiveDate: undefined, expected: null },
    { name: "setting empty", legalEffectiveDate: "", expected: null },
    {
      name: "setting a real date",
      legalEffectiveDate: "2027-01-05",
      expected: "2027-01-05",
    },
    {
      name: "setting not a real date",
      legalEffectiveDate: "2027-02-30",
      expected: null,
    },
  ])(
    "returns $expected when the $name",
    async ({ legalEffectiveDate, expected }) => {
      const app = createWorkerApp({
        ...createInMemoryDependencies(),
        legalEffectiveDate,
      });
      const response = await requestJson(
        app,
        "/api/legal-documents/effective-date",
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ effectiveDate: expected });
    },
  );
});
