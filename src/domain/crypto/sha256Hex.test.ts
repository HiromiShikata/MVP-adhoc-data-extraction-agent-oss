import { describe, expect, it } from "vitest";
import { sha256Hex } from "./sha256Hex";

describe("sha256Hex", () => {
  it("returns lowercase SHA-256 UTF-8 hex", async () => {
    const cases = [
      ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
      [
        "hello",
        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
      ],
      [
        "架空",
        "ea62cd5c0a72b746537bc685d4de0afd88a987a026bef340ad931f6f8e9c0564",
      ],
    ] as const;
    for (const [value, expected] of cases) {
      await expect(sha256Hex(value)).resolves.toBe(expected);
    }
  });
});
