import type { PasswordHasher } from "../password/passwordHash";
import { sessionTokenHash } from "../session/sessionTokenHash";
import type { SessionRepository } from "./adapter-interface/repository/SessionRepository";
import type { UserRepository } from "./adapter-interface/repository/UserRepository";

type LoginInput = {
  email: string;
  password: string;
  nowIso: string;
};

type LoginResult =
  | { ok: true; userId: string; sessionToken: string }
  | { ok: false; reason: "invalid_credentials" | "suspended" };

const randomToken = (): string => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
};

export const loginUser = async (
  dependencies: {
    users: UserRepository;
    sessions: SessionRepository;
    passwordHasher: Pick<PasswordHasher, "verifyPassword">;
  },
  input: LoginInput,
): Promise<LoginResult> => {
  const user = await dependencies.users.findByEmail(input.email);
  if (
    !user?.passwordHash ||
    !(await dependencies.passwordHasher.verifyPassword(
      input.password,
      user.passwordHash,
    ))
  )
    return { ok: false, reason: "invalid_credentials" };
  if (user.suspended) return { ok: false, reason: "suspended" };
  const sessionToken = randomToken();
  const tokenHash = await sessionTokenHash(sessionToken);
  const expiresAt = new Date(
    Date.parse(input.nowIso) + 12 * 60 * 60 * 1000,
  ).toISOString();
  await dependencies.sessions.save(tokenHash, user.id, expiresAt);
  return { ok: true, userId: user.id, sessionToken };
};
