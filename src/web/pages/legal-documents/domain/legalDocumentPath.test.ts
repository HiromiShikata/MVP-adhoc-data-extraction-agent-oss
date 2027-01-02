import { describe, expect, it } from "vitest";
import { legalDocumentCodes } from "./LegalDocument";
import {
  legalDocumentCodeFromPathSegment,
  legalDocumentPathFor,
} from "./legalDocumentPath";

describe("legal document paths", () => {
  it.each(legalDocumentCodes.map((code) => ({ code })))(
    "round-trips $code through its path segment",
    ({ code }) => {
      const segment = legalDocumentPathFor(code).replace("/legal/", "");
      expect(legalDocumentCodeFromPathSegment(segment)).toBe(code);
    },
  );
  it.each([
    { segment: "", expected: null },
    { segment: "unknown", expected: null },
    { segment: "Terms", expected: null },
  ])('returns $expected for segment "$segment"', ({ segment, expected }) => {
    expect(legalDocumentCodeFromPathSegment(segment)).toBe(expected);
  });
});
