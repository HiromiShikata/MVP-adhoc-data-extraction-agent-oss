import { describe, expect, it } from "vitest";
import { toCsv } from "./toCsv";

describe("CSV serialization", () => {
  it("serializes headers and escaped fields with CRLF lines", () => {
    const cases = [
      {
        columns: ["name", "count", "note"],
        rows: [{ name: "Alice", count: 3, note: null }],
        expected: "name,count,note\r\nAlice,3,\r\n",
      },
      {
        columns: ["value"],
        rows: [
          { value: "comma,value" },
          { value: 'quote"value' },
          { value: "line\r\nbreak" },
        ],
        expected:
          'value\r\n"comma,value"\r\n"quote""value"\r\n"line\r\nbreak"\r\n',
      },
    ];

    for (const testCase of cases) {
      expect(toCsv(testCase.columns, testCase.rows)).toBe(testCase.expected);
    }
  });

  it.each([
    { value: "=1+1", expected: "'=1+1" },
    { value: "+SUM(A1:A2)", expected: "'+SUM(A1:A2)" },
    { value: "-10", expected: "'-10" },
    { value: "@A1", expected: "'@A1" },
    { value: "plain", expected: "plain" },
    { value: null, expected: "" },
    { value: undefined, expected: "" },
  ])("neutralizes formula-like string values", ({ value, expected }) => {
    expect(toCsv(["value"], [{ value }])).toBe(`value\r\n${expected}\r\n`);
  });

  it("keeps numeric negative values unchanged", () => {
    expect(toCsv(["value"], [{ value: -3 }])).toBe("value\r\n-3\r\n");
  });
});
