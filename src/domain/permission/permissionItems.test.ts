import { describe, expect, it } from "vitest";
import { canPerform, permissionItems } from "./permissionItems";

describe("permission items", () => {
  it("defines the complete permission catalog", () => {
    const expectedItems = [
      ["requests.create-and-view", "dataSource"],
      ["request-results.view", "dataSource"],
      ["data-sources.manage", "dataSource"],
      ["imports.run", "dataSource"],
      ["spot-support.handle", "dataSource"],
      ["rules-and-terms.manage", "tenant"],
      ["users.manage", "tenant"],
      ["roles.manage", "tenant"],
      ["invitations.issue", "tenant"],
      ["tenant-settings.manage", "tenant"],
      ["audit-logs.view", "tenant"],
    ];

    expect(permissionItems).toEqual(
      expectedItems.map(([code, kind]) => ({ code, kind })),
    );
  });

  it("evaluates grants with table-driven scope rules", () => {
    const cases = [
      {
        name: "matching all-source grant",
        grants: [{ code: "imports.run", dataSourceId: null }],
        code: "imports.run",
        dataSourceId: "source-a",
        expected: true,
      },
      {
        name: "matching source grant",
        grants: [{ code: "imports.run", dataSourceId: "source-a" }],
        code: "imports.run",
        dataSourceId: "source-a",
        expected: true,
      },
      {
        name: "missing code",
        grants: [{ code: "imports.run", dataSourceId: null }],
        code: "users.manage",
        dataSourceId: "source-a",
        expected: false,
      },
      {
        name: "grant for another source",
        grants: [{ code: "imports.run", dataSourceId: "source-b" }],
        code: "imports.run",
        dataSourceId: "source-a",
        expected: false,
      },
      {
        name: "tenant permission ignores grant source",
        grants: [{ code: "users.manage", dataSourceId: "source-b" }],
        code: "users.manage",
        dataSourceId: "source-a",
        expected: true,
      },
    ];

    for (const testCase of cases) {
      expect(
        canPerform(testCase.grants, testCase.code, testCase.dataSourceId),
        testCase.name,
      ).toBe(testCase.expected);
    }
  });
});
