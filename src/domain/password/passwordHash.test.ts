import { describe, expect, it } from "vitest";
import {
  createPasswordHasher,
  productionPasswordHasher,
  productionPasswordIterations,
} from "./passwordHash";
import { testPasswordHasher } from "./passwordHash.testSupport";

describe("password hashing", () => {
  it("hashes and verifies passwords with random salts", async () => {
    const plainPassword = "correct horse battery staple";
    const differentPassword = "incorrect horse battery staple";
    const { hashPassword, verifyPassword } = testPasswordHasher;
    const firstHash = await hashPassword(plainPassword);
    const secondHash = await hashPassword(plainPassword);

    expect(typeof firstHash).toBe("string");
    expect(firstHash.startsWith("pbkdf2$1000$")).toBe(true);
    expect(await verifyPassword(plainPassword, firstHash)).toBe(true);
    expect(await verifyPassword(differentPassword, firstHash)).toBe(false);
    expect(secondHash).not.toBe(firstHash);
    expect(firstHash).not.toContain(plainPassword);
    expect(secondHash).not.toContain(plainPassword);
  });

  it("uses 100,000 iterations for production without hashing at that cost", () => {
    expect(productionPasswordIterations).toBe(100000);
    expect(productionPasswordHasher.iterations).toBe(100000);
  });

  it("does not verify a hash made with a different iteration count", async () => {
    const hash = await testPasswordHasher.hashPassword("pw");
    expect(
      await createPasswordHasher({ iterations: 2000 }).verifyPassword(
        "pw",
        hash,
      ),
    ).toBe(false);
  });
});
