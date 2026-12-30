import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { Layout } from "./Layout";

const renderMenu = (permissions: string[]) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <Layout
        me={{
          name: "利用者",
          tenantName: "テナント",
          isSuperAdmin: false,
          roleNames: ["ユーザー"],
          permissions: permissions.map((code) => ({ code })),
        }}
      >
        <div>本文</div>
      </Layout>
    </MemoryRouter>,
  );

describe("Layout permission menu", () => {
  it("hides each protected menu item without its matching permission", () => {
    const cases = [
      { permission: "data-sources.manage", label: "データ源" },
      { permission: "rules-and-terms.manage", label: "ルールと用語" },
      { permission: "spot-support.handle", label: "整備の依頼" },
    ];

    for (const testCase of cases) {
      const markup = renderMenu([]);
      expect(markup).not.toContain(testCase.label);
      expect(renderMenu([testCase.permission])).toContain(testCase.label);
    }
  });

  it("keeps all protected menu items for a user with all matching permissions", () => {
    const markup = renderMenu([
      "data-sources.manage",
      "rules-and-terms.manage",
      "spot-support.handle",
    ]);

    expect(markup).toContain("データ源");
    expect(markup).toContain("ルールと用語");
    expect(markup).toContain("整備の依頼");
  });
});
