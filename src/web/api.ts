import type { SsoSaveResult } from "./pages/settings/domain/SsoSaveResult";

export class ApiError extends Error {
  constructor(
    readonly code: string | null,
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const browserInit = {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    credentials: "include",
  } as unknown as RequestInit;
  const response = await fetch(`/api${path}`, browserInit);
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string | { message?: string };
    } | null;
    const error = body?.error;
    throw new ApiError(
      typeof error === "string" ? error : null,
      (typeof error === "object" && error?.message) || "通信に失敗しました",
      response.status,
    );
  }
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}
export const send = (method: string, body: unknown) => ({
  method,
  body: JSON.stringify(body),
});

export type TenantSsoSettings = {
  configured: boolean;
  issuer?: string;
  clientId?: string;
  enforceSso?: boolean;
};
export const getTenantSsoSettings = () => api<TenantSsoSettings>("/tenant/sso");
const ssoSaveFailureCodes = [
  "invalid_issuer",
  "issuer_unreachable",
  "client_secret_required",
] as const satisfies readonly SsoSaveResult[];
export const saveTenantSsoSettings = async (input: {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  enforceSso: boolean;
}): Promise<SsoSaveResult> => {
  try {
    await api<{ ok: true }>("/tenant/sso", send("PUT", input));
    return "success";
  } catch (error) {
    console.error("SSO settings save failed", error);
    const failure = ssoSaveFailureCodes.find(
      (code) => error instanceof ApiError && error.code === code,
    );
    return failure ?? "unavailable";
  }
};
export const deleteTenantSsoSettings = async (): Promise<SsoSaveResult> => {
  try {
    await api<{ ok: true }>("/tenant/sso", { method: "DELETE" });
    return "success";
  } catch (error) {
    console.error("SSO settings delete failed", error);
    return "unavailable";
  }
};
