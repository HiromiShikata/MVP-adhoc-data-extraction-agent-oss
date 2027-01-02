import { describe, expect, it } from "vitest";
import { ssoSaveBodyFor } from "./ssoSaveRequest";

describe("ssoSaveBodyFor", () => {
  it("builds the save body, sending an empty secret as null so the stored secret is kept", () => {
    const base = {
      issuer: "https://issuer.example.invalid",
      clientId: "client-1",
    };
    const cases = [
      {
        name: "an empty secret is sent as null",
        input: { ...base, clientSecret: "", enforceSso: true },
        expected: { ...base, clientSecret: null, enforceSso: true },
      },
      {
        name: "a typed secret is sent as typed",
        input: { ...base, clientSecret: "typed-secret", enforceSso: false },
        expected: { ...base, clientSecret: "typed-secret", enforceSso: false },
      },
      {
        name: "enforceSso false is kept as false",
        input: { ...base, clientSecret: "", enforceSso: false },
        expected: { ...base, clientSecret: null, enforceSso: false },
      },
    ] as const;
    for (const testCase of cases)
      expect(ssoSaveBodyFor(testCase.input), testCase.name).toEqual(
        testCase.expected,
      );
  });
});
