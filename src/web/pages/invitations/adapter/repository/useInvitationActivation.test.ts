import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InvitationInfo } from "../../domain/Invitation";

const mockedApi = vi.fn();
const mockedUseParams = vi.fn(() => ({ token: "invitation-token" }));
const mockedNavigate = vi.fn();
let effectCallback: (() => void) | undefined;
let stateValues: unknown[] = [];
let stateIndex = 0;

vi.mock("../../../../api", () => ({
  api: mockedApi,
  send: vi.fn(),
}));
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockedNavigate,
  useParams: mockedUseParams,
}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return {
    ...actual,
    useEffect: (callback: () => void) => {
      effectCallback = callback;
    },
    useState: (initialValue: unknown) => {
      const currentIndex = stateIndex++;
      if (stateValues[currentIndex] === undefined) {
        stateValues[currentIndex] = initialValue;
      }
      return [
        stateValues[currentIndex],
        (nextValue: unknown) => {
          stateValues[currentIndex] = nextValue;
        },
      ];
    },
  };
});

const renderInvitationActivation = async () => {
  const { useInvitationActivation } = await import("./useInvitationActivation");
  stateIndex = 0;
  const initialResult = useInvitationActivation();
  await effectCallback?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  stateIndex = 0;
  const result = useInvitationActivation();
  return { initialResult, result };
};

describe("useInvitationActivation invitation lookup", () => {
  beforeEach(() => {
    mockedApi.mockReset();
    mockedNavigate.mockReset();
    effectCallback = undefined;
    stateValues = [];
    stateIndex = 0;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("returns the invitation after lookup succeeds", async () => {
    const invitation: InvitationInfo = {
      email: "member@example.invalid",
      name: "Example Member",
      tenantName: "Example Tenant",
    };
    mockedApi.mockResolvedValue(invitation);

    const { result } = await renderInvitationActivation();

    expect(result.info).toEqual(invitation);
    expect(result.loading).toBe(false);
  });

  it.each([
    {
      name: "HTTP 404",
      error: Object.assign(new Error("not found"), { status: 404 }),
      expectedError: "",
      logsError: false,
    },
    {
      name: "a network error",
      error: new Error("network unavailable"),
      expectedError: "招待を読み込めませんでした",
      logsError: true,
    },
    {
      name: "HTTP 500",
      error: Object.assign(new Error("server failure"), { status: 500 }),
      expectedError: "招待を読み込めませんでした",
      logsError: true,
    },
  ])(
    "returns the expected state when lookup fails with $name",
    async ({ error, expectedError, logsError }) => {
      mockedApi.mockRejectedValue(error);

      const { result } = await renderInvitationActivation();

      expect(result.info).toBeNull();
      expect(result.loading).toBe(false);
      expect(result.error).toBe(expectedError);
      if (logsError) {
        expect(console.error).toHaveBeenCalledWith(error);
      } else {
        expect(console.error).not.toHaveBeenCalled();
      }
    },
  );
});
