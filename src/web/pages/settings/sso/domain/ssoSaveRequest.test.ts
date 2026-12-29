import { describe, expect, it } from "vitest";
import { ssoSaveRequestFor } from "./ssoSaveRequest";

describe("ssoSaveRequestFor", () => {
  it("decides the save request from enabled, configured, and the typed values", () => {
    const base = {
      issuer: "https://issuer.example.invalid",
      clientId: "client-1",
    };
    const cases = [
      {
        name: "enabled with an empty secret keeps the stored secret as null",
        input: {
          ...base,
          enabled: true,
          configured: true,
          clientSecret: "",
          enforceSso: true,
        },
        expected: {
          kind: "put",
          body: { ...base, clientSecret: null, enforceSso: true },
        },
      },
      {
        name: "enabled with a typed secret sends it",
        input: {
          ...base,
          enabled: true,
          configured: false,
          clientSecret: "typed-secret",
          enforceSso: false,
        },
        expected: {
          kind: "put",
          body: { ...base, clientSecret: "typed-secret", enforceSso: false },
        },
      },
      {
        name: "enabled preserves enforceSso false from the loaded settings",
        input: {
          ...base,
          enabled: true,
          configured: true,
          clientSecret: "",
          enforceSso: false,
        },
        expected: {
          kind: "put",
          body: { ...base, clientSecret: null, enforceSso: false },
        },
      },
      {
        name: "disabled on a configured tenant deletes the settings",
        input: {
          ...base,
          enabled: false,
          configured: true,
          clientSecret: "",
          enforceSso: true,
        },
        expected: { kind: "delete" },
      },
      {
        name: "disabled on an unconfigured tenant sends nothing",
        input: {
          ...base,
          enabled: false,
          configured: false,
          clientSecret: "",
          enforceSso: false,
        },
        expected: { kind: "none" },
      },
    ] as const;
    for (const testCase of cases)
      expect(ssoSaveRequestFor(testCase.input), testCase.name).toEqual(
        testCase.expected,
      );
  });
});
