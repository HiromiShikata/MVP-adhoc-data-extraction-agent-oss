import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const childEnvironment = (): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );

const verifyDeployCommitScript = fileURLToPath(
  new URL("../../scripts/verify-deploy-commit.sh", import.meta.url),
);

const runGit = (repositoryPath: string, ...arguments_: string[]) =>
  execFileSync("git", arguments_, {
    cwd: repositoryPath,
    encoding: "utf8",
    env: childEnvironment(),
  }).trim();

const runVerifyDeployCommit = (repositoryPath: string, value: string) =>
  spawnSync("bash", [verifyDeployCommitScript, value], {
    cwd: repositoryPath,
    encoding: "utf8",
    env: childEnvironment(),
  });

const setupTimeoutMs = 60_000;

describe("verify-deploy-commit.sh", {
  timeout: setupTimeoutMs,
  hookTimeout: setupTimeoutMs,
}, () => {
  let repositoryPath: string;
  let decoyRepositoryPath: string;
  let mainCommit: string;
  let sideCommit: string;

  beforeAll(() => {
    repositoryPath = mkdtempSync(join(tmpdir(), "verify-deploy-commit-"));
    decoyRepositoryPath = mkdtempSync(join(tmpdir(), "verify-deploy-decoy-"));
    runGit(decoyRepositoryPath, "init", "-q");
    runGit(repositoryPath, "init", "-q");
    runGit(repositoryPath, "config", "user.name", "Example Developer");
    runGit(repositoryPath, "config", "user.email", "developer@example.com");

    writeFileSync(join(repositoryPath, "history.txt"), "A\n");
    runGit(repositoryPath, "add", "history.txt");
    runGit(repositoryPath, "commit", "-q", "-m", "commit A");
    runGit(repositoryPath, "branch", "-M", "main");

    writeFileSync(join(repositoryPath, "history.txt"), "A\nB\n");
    runGit(repositoryPath, "commit", "-q", "-am", "commit B");
    mainCommit = runGit(repositoryPath, "rev-parse", "HEAD");

    runGit(repositoryPath, "switch", "-q", "-c", "side", "HEAD~1");
    writeFileSync(join(repositoryPath, "history.txt"), "A\nC\n");
    runGit(repositoryPath, "commit", "-q", "-am", "commit C");
    sideCommit = runGit(repositoryPath, "rev-parse", "HEAD");

    runGit(repositoryPath, "switch", "-q", "main");
    runGit(
      repositoryPath,
      "update-ref",
      "refs/remotes/origin/main",
      mainCommit,
    );
  });

  afterAll(() => {
    rmSync(repositoryPath, { recursive: true, force: true });
    rmSync(decoyRepositoryPath, { recursive: true, force: true });
  });

  it("passes for a commit contained in main", () => {
    const result = runVerifyDeployCommit(repositoryPath, mainCommit);

    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(mainCommit);
  });

  it("fails for a commit not contained in main", () => {
    const result = runVerifyDeployCommit(repositoryPath, sideCommit);

    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toMatch(/^verify-deploy-commit:/);
  });

  it("fails for a short SHA", () => {
    const result = runVerifyDeployCommit(
      repositoryPath,
      mainCommit.slice(0, 7),
    );

    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toMatch(/^verify-deploy-commit:/);
  });

  it("fails for an empty value", () => {
    const result = runVerifyDeployCommit(repositoryPath, "");

    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toMatch(/^verify-deploy-commit:/);
  });

  it("fails for a branch name", () => {
    const result = runVerifyDeployCommit(repositoryPath, "main");

    expect(result.status).toBe(1);
    expect(result.stderr.trim()).toMatch(/^verify-deploy-commit:/);
  });

  it("does not write git config into the repository named by an inherited GIT_DIR", () => {
    const previousGitDir = process.env.GIT_DIR;
    process.env.GIT_DIR = join(decoyRepositoryPath, ".git");
    try {
      runGit(repositoryPath, "config", "verify.marker", "fixture");
      const result = runVerifyDeployCommit(repositoryPath, mainCommit);
      expect(result.status).toBe(0);
    } finally {
      if (previousGitDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = previousGitDir;
    }

    expect(runGit(repositoryPath, "config", "--get", "verify.marker")).toBe(
      "fixture",
    );
    expect(() =>
      runGit(
        decoyRepositoryPath,
        "config",
        "--local",
        "--get",
        "verify.marker",
      ),
    ).toThrow();
    expect(runGit(repositoryPath, "config", "--get", "user.name")).toBe(
      "Example Developer",
    );
    expect(() =>
      runGit(decoyRepositoryPath, "config", "--local", "--get", "user.name"),
    ).toThrow();
  });
});
