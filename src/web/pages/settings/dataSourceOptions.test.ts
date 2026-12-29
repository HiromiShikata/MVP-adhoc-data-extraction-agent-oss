import { describe, expect, it } from "vitest";
import {
  loadDataSourceOptions,
  roleSaveBlockedByFailedSources,
} from "./dataSourceOptions";

describe("loadDataSourceOptions", () => {
  it("returns the sources and a loaded status when the request succeeds", async () => {
    const sources = [{ id: "s1", name: "営業日報" }];
    const result = await loadDataSourceOptions(async () => sources);
    expect(result).toEqual({ status: "loaded", sources });
  });

  it("returns no sources and a failed status when the request fails", async () => {
    const result = await loadDataSourceOptions(async () => {
      throw new Error("HTTP 500");
    });
    expect(result).toEqual({ status: "failed", sources: [] });
  });
});

describe("roleSaveBlockedByFailedSources", () => {
  it.each([
    ["failed", ["dataSource"], true],
    ["failed", ["tenant"], false],
    ["failed", [], false],
    ["loaded", ["dataSource"], false],
  ] as const)(
    "status %s with permission kinds %j is blocked=%s",
    (status, kinds, expected) => {
      expect(roleSaveBlockedByFailedSources(status, [...kinds])).toBe(expected);
    },
  );
});
