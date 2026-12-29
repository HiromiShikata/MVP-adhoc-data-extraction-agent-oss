import { describe, expect, it } from "vitest";
import { isPermissionAuditScreensEnabled } from "./featureFlags";

describe("isPermissionAuditScreensEnabled", () => {
  it.each([
    ["true", true],
    [undefined, false],
    ["", false],
    ["false", false],
    ["1", false],
  ])("returns the flag state for %p", (raw, expected) => {
    expect(isPermissionAuditScreensEnabled(raw)).toBe(expected);
  });
});
