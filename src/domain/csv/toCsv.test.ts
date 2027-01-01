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

  it("leaves formula-like values unchanged regardless of an option", () => {
    const cases = [
      { value: "-5", expected: "-5" },
      { value: "+SUM(A1:A2)", expected: "+SUM(A1:A2)" },
      {
        value: '=HYPERLINK("https://x")',
        expected: '"=HYPERLINK(""https://x"")"',
      },
      { value: "@user", expected: "@user" },
      { value: "\t=SUM(A1:A2)", expected: "\t=SUM(A1:A2)" },
      { value: "\r=SUM(A1:A2)", expected: '"\r=SUM(A1:A2)"' },
    ];

    for (const testCase of cases) {
      const toCsvWithOption = toCsv as unknown as (
        columns: readonly string[],
        rows: readonly Record<string, unknown>[],
        option: unknown,
      ) => string;
      expect(toCsv(["value"], [testCase])).toBe(
        `value\r\n${testCase.expected}\r\n`,
      );
      expect(
        toCsvWithOption(["value"], [testCase], { neutralizeFormulas: true }),
      ).toBe(`value\r\n${testCase.expected}\r\n`);
    }
  });

  it("leaves formula-like cells unchanged without formula neutralization", () => {
    expect(toCsv(["value"], [{ value: '=HYPERLINK("https://x")' }])).toBe(
      'value\r\n"=HYPERLINK(""https://x"")"\r\n',
    );
  });
});
