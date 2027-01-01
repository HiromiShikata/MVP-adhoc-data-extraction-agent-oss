import { describe, expect, it } from "vitest";
import type { RoleGrantSelection } from "./roleGrantSelection";
import {
  dataSourceScopeAvailability,
  roleGrantsFromSelections,
} from "./roleGrantSelection";

describe("role grant selection", () => {
  it("maps scopes according to permission kind", () => {
    const cases: Array<{
      input: RoleGrantSelection[];
      expected: { code: string; dataSourceId: string | null }[];
    }> = [
      {
        input: [{ code: "imports.run", scope: { kind: "all" } }],
        expected: [{ code: "imports.run", dataSourceId: null }],
      },
      {
        input: [
          {
            code: "imports.run",
            scope: { kind: "dataSource", dataSourceId: "source-a" },
          },
        ],
        expected: [{ code: "imports.run", dataSourceId: "source-a" }],
      },
      {
        input: [
          {
            code: "users.manage",
            scope: { kind: "dataSource", dataSourceId: "source-a" },
          },
        ],
        expected: [{ code: "users.manage", dataSourceId: null }],
      },
      {
        input: [
          { code: "roles.manage", scope: { kind: "all" } },
          {
            code: "requests.create-and-view",
            scope: { kind: "dataSource", dataSourceId: "source-b" },
          },
        ],
        expected: [
          { code: "requests.create-and-view", dataSourceId: "source-b" },
          { code: "roles.manage", dataSourceId: null },
        ],
      },
    ];

    for (const testCase of cases) {
      expect(roleGrantsFromSelections(testCase.input)).toEqual(
        testCase.expected,
      );
    }
  });

  it("keeps the first known selection and drops unknown codes", () => {
    const cases: Array<{
      input: RoleGrantSelection[];
      expected: { code: string; dataSourceId: string | null }[];
    }> = [
      {
        input: [],
        expected: [],
      },
      {
        input: [
          {
            code: "imports.run",
            scope: { kind: "dataSource", dataSourceId: "first-source" },
          },
          {
            code: "imports.run",
            scope: { kind: "dataSource", dataSourceId: "second-source" },
          },
          { code: "not-in-catalogue", scope: { kind: "all" } },
        ],
        expected: [{ code: "imports.run", dataSourceId: "first-source" }],
      },
      {
        input: [
          { code: "audit-logs.view", scope: { kind: "all" } },
          { code: "data-sources.manage", scope: { kind: "all" } },
          { code: "requests.create-and-view", scope: { kind: "all" } },
        ],
        expected: [
          { code: "requests.create-and-view", dataSourceId: null },
          { code: "data-sources.manage", dataSourceId: null },
          { code: "audit-logs.view", dataSourceId: null },
        ],
      },
    ];

    for (const testCase of cases) {
      expect(roleGrantsFromSelections(testCase.input)).toEqual(
        testCase.expected,
      );
    }
  });

  it("offers the specific data source scope only when the data source list loaded", () => {
    const cases: Array<{
      sourcesStatus: "loaded" | "failed";
      expected: { allDataSources: true; specificDataSource: boolean };
    }> = [
      {
        sourcesStatus: "loaded",
        expected: { allDataSources: true, specificDataSource: true },
      },
      {
        sourcesStatus: "failed",
        expected: { allDataSources: true, specificDataSource: false },
      },
    ];

    for (const testCase of cases) {
      expect(dataSourceScopeAvailability(testCase.sourcesStatus)).toEqual(
        testCase.expected,
      );
    }
  });
});
