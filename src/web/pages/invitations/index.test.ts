import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useInvitationActivation } from "./adapter/repository/useInvitationActivation";
import { InvitationPage } from "./index";

vi.mock("./adapter/repository/useInvitationActivation", () => ({
  useInvitationActivation: vi.fn(),
}));
vi.mock("./adapter/presentation/InvitationActivationForm", () => ({
  InvitationActivationForm: () =>
    React.createElement("div", null, "アカウントの有効化"),
}));

const mockedUseInvitationActivation = vi.mocked(useInvitationActivation);

const renderInvitationPage = () =>
  renderToStaticMarkup(React.createElement(InvitationPage));

describe("InvitationPage loading state", () => {
  it("shows loading feedback while invitation lookup is pending", () => {
    mockedUseInvitationActivation.mockReturnValue({
      loading: true,
      info: null,
      error: "",
      accept: vi.fn(),
    });

    const markup = renderInvitationPage();

    expect(markup).toContain("読み込み中");
    expect(markup).not.toContain("招待が見つかりません");
  });

  it("shows not-found feedback after a lookup with no invitation", () => {
    mockedUseInvitationActivation.mockReturnValue({
      loading: false,
      info: null,
      error: "",
      accept: vi.fn(),
    });

    const markup = renderInvitationPage();

    expect(markup).toContain("招待が見つかりません");
    expect(markup).not.toContain("読み込み中");
  });

  it("shows the activation form after a successful lookup", () => {
    mockedUseInvitationActivation.mockReturnValue({
      loading: false,
      info: {
        email: "member@example.invalid",
        name: "Example Member",
        tenantName: "Example Tenant",
      },
      error: "",
      accept: vi.fn(),
    });

    const markup = renderInvitationPage();

    expect(markup).toContain("アカウントの有効化");
    expect(markup).not.toContain("招待が見つかりません");
  });

  it("shows the lookup error instead of not-found feedback", () => {
    mockedUseInvitationActivation.mockReturnValue({
      loading: false,
      info: null,
      error: "招待を読み込めませんでした",
      accept: vi.fn(),
    });

    const markup = renderInvitationPage();

    expect(markup).toContain("招待を読み込めませんでした");
    expect(markup).not.toContain("招待が見つかりません");
  });
});
