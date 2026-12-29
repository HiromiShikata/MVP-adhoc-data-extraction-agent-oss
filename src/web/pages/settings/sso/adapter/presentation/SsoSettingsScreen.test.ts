import { createElement, isValidElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { SsoSettingsScreen } from "./SsoSettingsScreen";

// Element-tree helpers: the presentational screen has no hooks, so it is called
// as a plain function and the returned React element tree is searched for the
// control that belongs to a label. No DOM library is installed for this package.
type AnyElement = ReactElement<Record<string, unknown>>;
type ScreenProps = Parameters<typeof SsoSettingsScreen>[0];
const HANDLER_PROPS = ["onChange", "onCheckedChange", "onClick"] as const;

const hasText = (value: unknown, text: string): boolean => {
  if (typeof value === "string") return value.trim() === text;
  if (Array.isArray(value)) return value.some((item) => hasText(item, text));
  if (isValidElement(value)) {
    const props: unknown = value.props;
    return (
      typeof props === "object" &&
      props !== null &&
      Object.values(props).some((prop) => hasText(prop, text))
    );
  }
  return false;
};
const childElements = (element: AnyElement): AnyElement[] => {
  const collect = (value: unknown): AnyElement[] => {
    if (Array.isArray(value)) return value.flatMap(collect);
    return isValidElement(value) ? [value as AnyElement] : [];
  };
  return Object.values(element.props).flatMap(collect);
};
const allElements = (root: AnyElement): AnyElement[] => [
  root,
  ...childElements(root).flatMap(allElements),
];
const isControl = (element: AnyElement): boolean =>
  element.type === "input" ||
  HANDLER_PROPS.some((name) => typeof element.props[name] === "function");
const controlsIn = (root: AnyElement): AnyElement[] =>
  allElements(root).filter(isControl);
const smallestScopeWith = (
  root: AnyElement,
  text: string,
): AnyElement | null => {
  if (!hasText(root, text) || controlsIn(root).length === 0) return null;
  for (const child of childElements(root)) {
    const inner = smallestScopeWith(child, text);
    if (inner) return inner;
  }
  return root;
};
const controlFor = (root: AnyElement, text: string): AnyElement => {
  const scope = smallestScopeWith(root, text);
  if (!scope) throw new Error(`no control is labelled ${text}`);
  const controls = controlsIn(scope);
  if (controls.length !== 1)
    throw new Error(
      `expected one control under ${text}, found ${controls.length}`,
    );
  return controls[0] as AnyElement;
};
const screenTree = (props: ScreenProps): AnyElement =>
  SsoSettingsScreen(props) as AnyElement;
const render = (props: ScreenProps): string =>
  renderToStaticMarkup(createElement(SsoSettingsScreen, props));
const countOccurrences = (haystack: string, needle: string): number =>
  haystack.split(needle).length - 1;

const baseProps = (): ScreenProps => ({
  loginUrl: "https://app.example.invalid/api/sso/tenant-1/start",
  callbackUrl: "https://app.example.invalid/api/sso/callback",
  enabled: false,
  issuer: "",
  clientId: "",
  clientSecret: "",
  secretSaved: false,
  message: null,
  onEnabledChange: vi.fn(),
  onIssuerChange: vi.fn(),
  onClientIdChange: vi.fn(),
  onClientSecretChange: vi.fn(),
  onSave: vi.fn(),
});

describe("SsoSettingsScreen", () => {
  it("renders the labels and the read-only URLs with their values", () => {
    const props = { ...baseProps(), issuer: "https://issuer.example.invalid" };
    const html = render(props);
    for (const label of [
      "SSO ログインを有効にする",
      "Issuer",
      "SSO ログイン URL",
      "クライアント ID",
      "クライアントシークレット",
      "コールバック URL",
      "保存",
    ])
      expect(html, label).toContain(label);
    expect(html).toContain(props.loginUrl);
    expect(html).toContain(props.callbackUrl);
    const tree = screenTree(props);
    expect(controlFor(tree, "SSO ログイン URL").props.value).toBe(
      props.loginUrl,
    );
    expect(controlFor(tree, "SSO ログイン URL").props.readOnly).toBe(true);
    expect(controlFor(tree, "コールバック URL").props.value).toBe(
      props.callbackUrl,
    );
    expect(controlFor(tree, "コールバック URL").props.readOnly).toBe(true);
    expect(controlFor(tree, "Issuer").props.value).toBe(props.issuer);
    expect(controlFor(tree, "クライアントシークレット").props.type).toBe(
      "password",
    );
  });
  it("shows the checkbox checked exactly when enabled is true", () => {
    const cases = [
      { enabled: true, checked: true },
      { enabled: false, checked: false },
    ] as const;
    for (const testCase of cases)
      expect(
        controlFor(
          screenTree({ ...baseProps(), enabled: testCase.enabled }),
          "SSO ログインを有効にする",
        ).props.checked,
        String(testCase.enabled),
      ).toBe(testCase.checked);
  });
  it("calls the matching change handler when each field is typed into", () => {
    const cases = [
      {
        label: "Issuer",
        handler: "onIssuerChange",
        value: "https://new.example.invalid",
      },
      {
        label: "クライアント ID",
        handler: "onClientIdChange",
        value: "client-typed",
      },
      {
        label: "クライアントシークレット",
        handler: "onClientSecretChange",
        value: "secret-typed",
      },
    ] as const;
    for (const testCase of cases) {
      const props = baseProps();
      const control = controlFor(screenTree(props), testCase.label);
      (control.props.onChange as (event: unknown) => void)({
        target: { value: testCase.value },
      });
      expect(props[testCase.handler], testCase.label).toHaveBeenCalledWith(
        testCase.value,
      );
    }
  });
  it("calls onEnabledChange with the opposite value when the checkbox is toggled", () => {
    for (const enabled of [true, false]) {
      const props = { ...baseProps(), enabled };
      const control = controlFor(screenTree(props), "SSO ログインを有効にする");
      if (typeof control.props.onCheckedChange === "function")
        (control.props.onCheckedChange as (value: boolean) => void)(!enabled);
      else
        (control.props.onChange as (event: unknown) => void)({
          target: { checked: !enabled },
        });
      expect(props.onEnabledChange, String(enabled)).toHaveBeenCalledWith(
        !enabled,
      );
    }
  });
  it("calls onSave when the 保存 button is clicked", () => {
    const props = baseProps();
    const button = controlFor(screenTree(props), "保存");
    (button.props.onClick as () => void)();
    expect(props.onSave).toHaveBeenCalledTimes(1);
  });
  it("shows the 保存済み badge exactly when a secret is saved", () => {
    for (const secretSaved of [true, false])
      expect(
        render({ ...baseProps(), secretSaved }).includes("保存済み"),
        String(secretSaved),
      ).toBe(secretSaved);
  });
  it("renders the message inside role=status only when a message is present", () => {
    const message = "SSO の設定を保存しました";
    expect(render({ ...baseProps(), message: null })).not.toContain(message);
    const html = render({ ...baseProps(), message });
    const statusAt = html.indexOf('role="status"');
    expect(statusAt).toBeGreaterThanOrEqual(0);
    expect(html.indexOf(message)).toBeGreaterThan(statusAt);
  });
  it("renders the client secret only as the value of the secret input", () => {
    const clientSecret = "secret-value-4f9a";
    const props = { ...baseProps(), clientSecret, secretSaved: true };
    expect(
      controlFor(screenTree(props), "クライアントシークレット").props.value,
    ).toBe(clientSecret);
    expect(countOccurrences(render(props), clientSecret)).toBe(1);
  });
  it("shows the saved-secret mask as the placeholder only, never as the value", () => {
    const mask = "●●●●●●●●●●●●";
    const cases = [
      { secretSaved: true, placeholder: mask },
      { secretSaved: false, placeholder: "" },
    ] as const;
    for (const testCase of cases) {
      const props = {
        ...baseProps(),
        clientSecret: "",
        secretSaved: testCase.secretSaved,
      };
      const control = controlFor(screenTree(props), "クライアントシークレット");
      expect(
        control.props.placeholder ?? "",
        String(testCase.secretSaved),
      ).toBe(testCase.placeholder);
      expect(control.props.value, String(testCase.secretSaved)).toBe("");
    }
  });
});
