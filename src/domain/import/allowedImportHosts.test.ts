import { describe, expect, it } from "vitest";
import {
  isAllowedImportUrl,
  parseAllowedImportHosts,
} from "./allowedImportHosts";

describe("parseAllowedImportHosts", () => {
  it.each([
    {
      input: "a.example.com,b.example.com",
      expected: ["a.example.com", "b.example.com"],
    },
    {
      input: " a.example.com , b.example.com ",
      expected: ["a.example.com", "b.example.com"],
    },
    { input: "a.example.com,,", expected: ["a.example.com"] },
    { input: undefined, expected: [] },
    { input: "", expected: [] },
  ])("parses $input", ({ input, expected }) => {
    expect(parseAllowedImportHosts(input)).toEqual(expected);
  });
});

describe("isAllowedImportUrl", () => {
  it.each([
    {
      name: "accepts https URL on an allowed host",
      value: "https://a.example.com/store",
      allowedHosts: ["a.example.com"],
      expected: true,
    },
    {
      name: "rejects http URL on an allowed host",
      value: "http://a.example.com/store",
      allowedHosts: ["a.example.com"],
      expected: false,
    },
    {
      name: "rejects https URL on a host not in the list",
      value: "https://b.example.com/store",
      allowedHosts: ["a.example.com"],
      expected: false,
    },
    {
      name: "rejects a host with an allowed name as a suffix",
      value: "https://evil-a.example.com/store",
      allowedHosts: ["a.example.com"],
      expected: false,
    },
    {
      name: "accepts an allowed host with an extra path",
      value: "https://a.example.com/store/path",
      allowedHosts: ["a.example.com"],
      expected: true,
    },
    {
      name: "rejects an unparsable string",
      value: "not a URL",
      allowedHosts: ["a.example.com"],
      expected: false,
    },
    {
      name: "rejects a number",
      value: 42,
      allowedHosts: ["a.example.com"],
      expected: false,
    },
    {
      name: "rejects undefined",
      value: undefined,
      allowedHosts: ["a.example.com"],
      expected: false,
    },
    {
      name: "rejects null",
      value: null,
      allowedHosts: ["a.example.com"],
      expected: false,
    },
    {
      name: "rejects an empty allowed list",
      value: "https://a.example.com/store",
      allowedHosts: [],
      expected: false,
    },
  ])("$name", ({ value, allowedHosts, expected }) => {
    expect(isAllowedImportUrl(value, allowedHosts)).toBe(expected);
  });
});
