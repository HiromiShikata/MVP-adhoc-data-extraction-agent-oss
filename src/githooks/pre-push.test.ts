import { spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const hookPath = fileURLToPath(
  new URL("../../.githooks/pre-push", import.meta.url),
);
const ZERO_SHA = "0000000000000000000000000000000000000000";
const SOME_SHA = "1111111111111111111111111111111111111111";

type Scenario = {
  name: string;
  deleteOnly: boolean;
  failPattern: string;
  expectedExitNonZero: boolean;
  expectedLog: string[];
};

const scenarios: Scenario[] = [
  {
    name: "runs lint, typecheck and changed tests and exits 0 when all pass",
    deleteOnly: false,
    failPattern: "",
    expectedExitNonZero: false,
    expectedLog: [
      "npm run lint",
      "npm run typecheck",
      "npx vitest run --changed origin/main --maxWorkers=1",
    ],
  },
  {
    name: "stops before typecheck and exits non-zero when lint fails",
    deleteOnly: false,
    failPattern: "npm run lint",
    expectedExitNonZero: true,
    expectedLog: ["npm run lint"],
  },
  {
    name: "exits non-zero when typecheck fails",
    deleteOnly: false,
    failPattern: "npm run typecheck",
    expectedExitNonZero: true,
    expectedLog: ["npm run lint", "npm run typecheck"],
  },
  {
    name: "exits non-zero when the changed tests fail",
    deleteOnly: false,
    failPattern: "npx vitest run --changed origin/main --maxWorkers=1",
    expectedExitNonZero: true,
    expectedLog: [
      "npm run lint",
      "npm run typecheck",
      "npx vitest run --changed origin/main --maxWorkers=1",
    ],
  },
  {
    name: "runs lint, typecheck and changed tests and exits 0 when the push only deletes a branch",
    deleteOnly: true,
    failPattern: "",
    expectedExitNonZero: false,
    expectedLog: [
      "npm run lint",
      "npm run typecheck",
      "npx vitest run --changed origin/main --maxWorkers=1",
    ],
  },
];

const fakeToolScript = (toolName: string): string =>
  [
    "#!/bin/sh",
    `printf '%s\\n' "${toolName} $*" >> "$FAKE_LOG"`,
    'if [ -n "$FAKE_FAIL_PATTERN" ]; then',
    `  case "${toolName} $*" in`,
    '    *"$FAKE_FAIL_PATTERN"*) exit 1 ;;',
    "  esac",
    "fi",
    "exit 0",
    "",
  ].join("\n");

let root = "";
let bin = "";
let logPath = "";
let stdinPath = "";

const runHook = (scenario: Scenario): { status: number; log: string[] } => {
  writeFileSync(logPath, "");
  const localSha = scenario.deleteOnly ? ZERO_SHA : SOME_SHA;
  writeFileSync(
    stdinPath,
    `refs/heads/feature ${localSha} refs/heads/feature ${SOME_SHA}\n`,
  );
  // The hook does not read stdin, so a pipe written by the parent can hit EPIPE
  // under load; a file descriptor gives the hook its refs without a race.
  const stdinFd = openSync(stdinPath, "r");
  const result = spawnSync("sh", [hookPath], {
    cwd: root,
    stdio: [stdinFd, "pipe", "pipe"],
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: process.env.HOME ?? root,
      FAKE_LOG: logPath,
      FAKE_FAIL_PATTERN: scenario.failPattern,
    },
  });
  closeSync(stdinFd);
  if (result.error) {
    throw result.error;
  }

  const log = readFileSync(logPath, "utf8")
    .split("\n")
    .filter((line) => line !== "");
  return { status: result.status ?? -1, log };
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "pre-push-hook-"));
  bin = join(root, "bin");
  logPath = join(root, "fake.log");
  stdinPath = join(root, "stdin.txt");
  mkdirSync(bin);
  for (const toolName of ["npm", "npx"]) {
    const toolPath = join(bin, toolName);
    writeFileSync(toolPath, fakeToolScript(toolName));
    chmodSync(toolPath, 0o755);
  }
});

afterAll(() => {
  if (root !== "") {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("pre-push hook", () => {
  it.each(scenarios)("$name", (scenario) => {
    const outcome = runHook(scenario);
    expect(outcome.log).toEqual(scenario.expectedLog);
    if (scenario.expectedExitNonZero) {
      expect(outcome.status).not.toBe(0);
    } else {
      expect(outcome.status).toBe(0);
    }
  });
});
