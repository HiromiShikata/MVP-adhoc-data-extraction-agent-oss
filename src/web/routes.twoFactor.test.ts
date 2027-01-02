import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const privateLoadingMarkup = '<div class="center">読み込み中…</div>';

const renderRouteWithFlag = async (path: string, flag: string | undefined) => {
  vi.resetModules();
  vi.stubEnv("VITE_TWO_FACTOR_ENABLED", flag);
  const { AppRoutes } = await import("./routes");
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(AppRoutes),
    ),
  );
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("two-factor login route", () => {
  it("serves /login/two-factor only when the flag resolves to ON", async () => {
    const cases: { name: string; flag: string | undefined; served: boolean }[] =
      [
        { name: "absent", flag: undefined, served: false },
        { name: "empty", flag: "", served: false },
        { name: "false", flag: "false", served: false },
        { name: "true", flag: "true", served: true },
      ];
    for (const testCase of cases) {
      const markup = await renderRouteWithFlag(
        "/login/two-factor",
        testCase.flag,
      );
      expect({
        name: testCase.name,
        served: markup !== privateLoadingMarkup,
      }).toEqual({ name: testCase.name, served: testCase.served });
    }
  }, 60_000);
});
