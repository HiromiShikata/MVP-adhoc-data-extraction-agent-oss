import { describe, expect, it, vi } from "vitest";
import { ApiError, api } from "./api";

describe("api error mapping", () => {
  it("maps structured and string error responses according to AC-19", async () => {
    const cases = [
      {
        name: "structured password reset error",
        body: {
          error: {
            code: "PASSWORD_RESET_USED",
            message: "Password reset link was used",
          },
        },
        status: 409,
        expected: {
          code: null,
          errorCode: "PASSWORD_RESET_USED",
          message: "Password reset link was used",
        },
      },
      {
        name: "string SSO error",
        body: { error: "sso_required" },
        status: 400,
        expected: {
          code: "sso_required",
          errorCode: null,
          message: "通信に失敗しました",
        },
      },
      {
        name: "structured error preserves the existing code behavior",
        body: { error: { code: "X", message: "m" } },
        status: 400,
        expected: { code: null, errorCode: "X", message: "m" },
      },
    ];

    try {
      for (const testCase of cases) {
        vi.stubGlobal(
          "fetch",
          vi.fn(
            async () =>
              new Response(JSON.stringify(testCase.body), {
                status: testCase.status,
                headers: { "content-type": "application/json" },
              }),
          ),
        );

        let receivedError: unknown;
        try {
          await api<unknown>("/password-resets", { method: "POST" });
        } catch (error) {
          receivedError = error;
        }

        expect(receivedError, testCase.name).toBeInstanceOf(ApiError);
        if (!(receivedError instanceof ApiError)) continue;
        expect(receivedError.code, testCase.name).toBe(testCase.expected.code);
        expect(receivedError.errorCode, testCase.name).toBe(
          testCase.expected.errorCode,
        );
        expect(receivedError.message, testCase.name).toBe(
          testCase.expected.message,
        );
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
