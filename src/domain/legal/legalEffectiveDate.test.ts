import { describe, expect, it } from "vitest";
import { legalEffectiveDateOrNull } from "./legalEffectiveDate";

describe("legalEffectiveDateOrNull", () => {
  it.each([
    { name: "unset", configured: undefined, expected: null },
    { name: "empty", configured: "", expected: null },
    { name: "valid date", configured: "2027-01-05", expected: "2027-01-05" },
    { name: "leap day", configured: "2028-02-29", expected: "2028-02-29" },
    { name: "non-leap February 29", configured: "2027-02-29", expected: null },
    { name: "month 13", configured: "2027-13-01", expected: null },
    { name: "Japanese format", configured: "2027年1月5日", expected: null },
    { name: "trailing text", configured: "2027-01-05T00:00", expected: null },
  ])("returns $expected for $name", ({ configured, expected }) => {
    expect(legalEffectiveDateOrNull(configured)).toBe(expected);
  });
});
