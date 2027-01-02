import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  setError: vi.fn(),
  api: vi.fn(),
}));

vi.mock("react", () => ({
  useState: (initial: string) => [initial, mocks.setError],
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock("../../../../api", () => ({
  api: mocks.api,
  send: (method: string, body: unknown) => ({
    method,
    body: JSON.stringify(body),
  }),
}));

import { useLogin } from "./useLogin";

const challenge = {
  mode: "verify" as const,
  challengeToken: "challenge-token",
  expiresAt: "2026-01-01T00:05:00.000Z",
};

describe("useLogin routing for a login that needs a second factor", () => {
  it("routes to the two-factor page and never shows the login error", async () => {
    const rows = [
      {
        name: "verify challenge",
        response: { twoFactor: challenge },
      },
      {
        name: "enroll challenge",
        response: { twoFactor: { ...challenge, mode: "enroll" as const } },
      },
    ];
    const { submit } = useLogin();
    for (const row of rows) {
      mocks.navigate.mockClear();
      mocks.setError.mockClear();
      mocks.api.mockResolvedValueOnce(row.response);
      await submit({
        email: "user@example.invalid",
        password: "password",
      });
      expect(mocks.navigate, row.name).toHaveBeenCalledWith(
        "/login/two-factor",
        {
          state: {
            twoFactor: row.response.twoFactor,
            email: "user@example.invalid",
          },
        },
      );
      expect(mocks.setError, row.name).not.toHaveBeenCalledWith(
        "ログインできません",
      );
    }
  });
});
