import { describe, expect, it } from "vitest";
import { permissionItems } from "../../../../../domain/permission/permissionItems";
import { permissionLabel, permissionLabels } from "./permissionLabels";

describe("permission labels", () => {
  it("has a Japanese label for every permission item the role form lists", () => {
    for (const item of permissionItems) {
      expect(permissionLabels[item.code]).toBeTruthy();
      expect(permissionLabel(item.code)).not.toBe(item.code);
    }
  });

  it("falls back to the code for an unknown permission", () => {
    expect(permissionLabel("unknown.code")).toBe("unknown.code");
  });
});
