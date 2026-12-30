import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signedInUser = {
  name: "利用者",
  tenantName: "テナント",
  isSuperAdmin: false,
  roleNames: ["ユーザー"],
  permissions: [] as { code: string }[],
};
let capturedApp: React.ReactElement;
let stateCall = 0;

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useEffect: () => undefined,
    useState: (initialState: unknown) => {
      const currentCall = stateCall++;
      if (currentCall === 0 && initialState === null) {
        return [signedInUser, vi.fn()] as unknown as [
          unknown,
          React.Dispatch<React.SetStateAction<unknown>>,
        ];
      }
      if (currentCall === 1 && initialState === false) {
        return [true, vi.fn()] as unknown as [
          unknown,
          React.Dispatch<React.SetStateAction<unknown>>,
        ];
      }
      if (currentCall === 2 && initialState === null) {
        return [signedInUser, vi.fn()] as unknown as [
          unknown,
          React.Dispatch<React.SetStateAction<unknown>>,
        ];
      }
      const fallbackUseState = actual.useState;
      return fallbackUseState(initialState);
    },
  };
});

vi.mock("react-dom/client", () => ({
  createRoot: () => ({
    render: (element: React.ReactElement) => (capturedApp = element),
  }),
}));

vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom",
    );
  const matches = (pattern: string, pathname: string) => {
    if (pattern === "*") return true;
    const patternParts = pattern.split("/").filter(Boolean);
    const pathParts = pathname.split("/").filter(Boolean);
    return (
      patternParts.length === pathParts.length &&
      patternParts.every(
        (part, index) => part.startsWith(":") || part === pathParts[index],
      )
    );
  };
  const Router = ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  );
  const Routes = ({ children }: { children: React.ReactNode }) => {
    const pathname = window.location.pathname;
    const route = React.Children.toArray(children).find((child) => {
      if (!React.isValidElement(child)) return false;
      return matches(
        String((child as React.ReactElement<{ path: string }>).props.path),
        pathname,
      );
    });
    return React.isValidElement(route)
      ? (route as React.ReactElement<{ element: React.ReactNode }>).props
          .element
      : null;
  };
  return {
    ...actual,
    BrowserRouter: Router,
    Routes,
    Navigate: () => <span>権限がありません</span>,
  };
});

vi.mock("./components/Layout", () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("./pages/admin-tenants", () => ({
  AdminTenantsPage: () => <div>ADMIN</div>,
}));
vi.mock("./pages/forbidden", () => ({
  ForbiddenPage: () => <div>権限がありません</div>,
}));
vi.mock("./pages/invitations", () => ({
  InvitationPage: () => <div>INVITATION</div>,
}));
vi.mock("./pages/login", () => ({ LoginPage: () => <div>LOGIN</div> }));
vi.mock("./pages/request-detail", () => ({
  RequestDetailPage: () => <div>REQUEST_DETAIL</div>,
}));
vi.mock("./pages/request-new", () => ({
  NewRequestPage: () => <div>REQUEST_NEW</div>,
}));
vi.mock("./pages/requests", () => ({
  RequestsPage: () => <div>REQUESTS</div>,
}));
vi.mock("./pages/rules", () => ({ RulesPage: () => <div>RULES_LIST</div> }));
vi.mock("./pages/settings", () => ({
  SettingsPage: () => <div>SETTINGS</div>,
}));
vi.mock("./pages/source-detail", () => ({
  SourceDetailPage: () => <div>SOURCE_DATA</div>,
}));
vi.mock("./pages/sources", () => ({
  SourcesPage: () => <div>SOURCE_LIST</div>,
}));
vi.mock("./pages/spot-support", () => ({
  SpotSupportPage: () => <div>SUPPORT</div>,
}));
vi.mock("./pages/tenant-detail", () => ({
  TenantDetailPage: () => <div>TENANT</div>,
}));

const renderAppAt = async (pathname: string, permissions: string[]) => {
  let browserWindow = globalThis.window;
  if (!browserWindow) {
    globalThis.window = {
      location: { pathname: "/" },
      history: {
        replaceState: (_state: unknown, _title: string, nextPath: string) =>
          ((globalThis.window as Window).location.pathname = nextPath),
      },
    } as unknown as Window & typeof globalThis;
    browserWindow = globalThis.window;
  }
  globalThis.document ??= {
    getElementById: () => ({}),
  } as unknown as Document;
  browserWindow.history.replaceState({}, "", pathname);
  signedInUser.permissions = permissions.map((code) => ({ code }));
  stateCall = 0;
  await import("./main");
  return renderToStaticMarkup(capturedApp);
};

describe("permission-protected routes", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("denies sources and rules routes without their matching permissions", async () => {
    const cases = [
      {
        path: "/sources",
        permission: "data-sources.manage",
        forbiddenMarker: "SOURCE_LIST",
      },
      {
        path: "/sources/source-1",
        permission: "data-sources.manage",
        forbiddenMarker: "SOURCE_DATA",
      },
      {
        path: "/rules",
        permission: "rules-and-terms.manage",
        forbiddenMarker: "RULES_LIST",
      },
    ];

    for (const testCase of cases) {
      const markup = await renderAppAt(testCase.path, []);
      expect(markup).toContain("権限がありません");
      expect(markup).not.toContain(testCase.forbiddenMarker);
    }
  });

  it("keeps protected pages available when the matching permission is present", async () => {
    const cases = [
      {
        path: "/sources",
        permission: "data-sources.manage",
        pageMarker: "SOURCE_LIST",
      },
      {
        path: "/sources/source-1",
        permission: "data-sources.manage",
        pageMarker: "SOURCE_DATA",
      },
      {
        path: "/rules",
        permission: "rules-and-terms.manage",
        pageMarker: "RULES_LIST",
      },
    ];

    for (const testCase of cases) {
      const markup = await renderAppAt(testCase.path, [testCase.permission]);
      expect(markup).toContain(testCase.pageMarker);
      expect(markup).not.toContain("権限がありません");
    }
  });
});
