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
});
