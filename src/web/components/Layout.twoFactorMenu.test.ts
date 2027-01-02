import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const signedInUser = {
  name: "User",
  tenantName: "Tenant",
  isSuperAdmin: false,
  roleNames: [],
  permissions: [],
};

const renderLayoutWithFlag = async (flag: string | undefined) => {
  vi.resetModules();
  vi.stubEnv("VITE_TWO_FACTOR_ENABLED", flag);
  const { Layout } = await import("./Layout");
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ["/requests"] },
      createElement(Layout, { me: signedInUser }, null),
    ),
  );
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("two-factor settings menu link", () => {
  it("shows the link to /settings/two-factor only when the flag resolves to ON", async () => {
    const cases: {
      name: string;
      flag: string | undefined;
      linkShown: boolean;
    }[] = [
      { name: "absent", flag: undefined, linkShown: false },
      { name: "empty", flag: "", linkShown: false },
      { name: "false", flag: "false", linkShown: false },
      { name: "true", flag: "true", linkShown: true },
    ];
    for (const testCase of cases) {
      const markup = await renderLayoutWithFlag(testCase.flag);
      expect({
        name: testCase.name,
        linkShown: markup.includes('href="/settings/two-factor"'),
      }).toEqual({ name: testCase.name, linkShown: testCase.linkShown });
    }
  });
});
