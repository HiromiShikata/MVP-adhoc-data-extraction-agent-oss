import { describe, expect, it } from "vitest";
import { legalDocumentViewStateFor } from "./legalDocumentViewState";

describe("legalDocumentViewStateFor", () => {
  it.each([
    {
      name: "still loading the setting",
      code: "termsOfService" as const,
      effectiveDate: { kind: "loading" as const },
      expectedKind: "loading",
    },
    {
      name: "setting empty, so the page is not served",
      code: "termsOfService" as const,
      effectiveDate: { kind: "loaded" as const, isoDate: null },
      expectedKind: "unavailable",
    },
    {
      name: "unknown document",
      code: null,
      effectiveDate: { kind: "loaded" as const, isoDate: "2027-01-05" },
      expectedKind: "unavailable",
    },
    {
      name: "malformed setting",
      code: "privacyPolicy" as const,
      effectiveDate: { kind: "loaded" as const, isoDate: "2027-02-30" },
      expectedKind: "unavailable",
    },
    {
      name: "served once the setting is a real date",
      code: "privacyPolicy" as const,
      effectiveDate: { kind: "loaded" as const, isoDate: "2027-01-05" },
      expectedKind: "ready",
    },
  ])(
    "returns $expectedKind when $name",
    ({ code, effectiveDate, expectedKind }) => {
      expect(legalDocumentViewStateFor(code, effectiveDate).kind).toBe(
        expectedKind,
      );
    },
  );
});
