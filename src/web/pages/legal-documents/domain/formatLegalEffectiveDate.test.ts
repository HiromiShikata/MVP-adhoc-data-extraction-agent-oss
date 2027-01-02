import { describe, expect, it } from "vitest";
import { formatLegalEffectiveDate } from "./formatLegalEffectiveDate";

describe("formatLegalEffectiveDate", () => {
  it.each([
    { isoDate: "2027-01-05", expected: "2027年1月5日" },
    { isoDate: "2028-02-29", expected: "2028年2月29日" },
    { isoDate: "2027-12-31", expected: "2027年12月31日" },
    { isoDate: "2027-02-29", expected: null },
    { isoDate: "2027-00-10", expected: null },
    { isoDate: "2027-1-5", expected: null },
    { isoDate: "", expected: null },
  ])("formats $isoDate as $expected", ({ isoDate, expected }) => {
    expect(formatLegalEffectiveDate(isoDate)).toBe(expected);
  });
});
