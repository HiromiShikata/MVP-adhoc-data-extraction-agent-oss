import { describe, expect, it } from "vitest";
import { ApiError } from "../../../api";
import { settlePasswordResetRequest } from "./PasswordReset";

describe("settlePasswordResetRequest", () => {
  it("reports every rejected request as failed and only a resolved one as submitted", async () => {
    const cases = [
      {
        name: "resolved request",
        sendRequest: async () => undefined,
        expected: "submitted",
      },
      {
        name: "network error",
        sendRequest: async () => {
          throw new TypeError("Failed to fetch");
        },
        expected: "failed",
      },
      {
        name: "server error",
        sendRequest: async () => {
          throw new ApiError(null, "通信に失敗しました", null);
        },
        expected: "failed",
      },
      {
        name: "not configured",
        sendRequest: async () => {
          throw new ApiError(
            null,
            "Password reset is not configured",
            null,
            "PASSWORD_RESET_NOT_CONFIGURED",
          );
        },
        expected: "failed",
      },
    ];
    for (const testCase of cases) {
      await expect(
        settlePasswordResetRequest(testCase.sendRequest),
        testCase.name,
      ).resolves.toBe(testCase.expected);
    }
  });
});
