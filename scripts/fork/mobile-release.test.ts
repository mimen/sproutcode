// oxlint-disable effecttsgo/node-builtin-import -- harness spawns the zsh release script against a temp repo.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";

const SCRIPT_SOURCE = NodePath.resolve(import.meta.dirname, "mobile-release.sh");

interface HarnessOptions {
  readonly localFp: string;
  readonly submitExitCode?: number;
  readonly cachedFp?: { readonly value: string; readonly ageDays: number };
}

function runMobileReleaseHarness(options: HarnessOptions) {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "fork-mobile-release-"));
  try {
    const repo = NodePath.join(root, "repo");
    const home = NodePath.join(root, "home");
    const bin = NodePath.join(root, "bin");
    const logPath = NodePath.join(root, "calls.log");
    NodeFS.mkdirSync(NodePath.join(repo, "apps/mobile"), { recursive: true });
    NodeFS.mkdirSync(NodePath.join(repo, "scripts/fork"), { recursive: true });
    NodeFS.mkdirSync(home, { recursive: true });
    NodeFS.mkdirSync(bin, { recursive: true });

    NodeFS.copyFileSync(SCRIPT_SOURCE, NodePath.join(repo, "scripts/fork/mobile-release.sh"));
    NodeFS.chmodSync(NodePath.join(repo, "scripts/fork/mobile-release.sh"), 0o755);
    NodeFS.writeFileSync(
      NodePath.join(repo, "scripts/fork/mobile-build-local.sh"),
      '#!/usr/bin/env bash\necho "build-local" >> "$HARNESS_LOG"\nprintf "ipa" > "$1"\n',
      { mode: 0o755 },
    );
    const originalEasJson = JSON.stringify({ submit: { fork: { ios: {} } } }, null, 2);
    NodeFS.writeFileSync(NodePath.join(repo, "apps/mobile/eas.json"), originalEasJson);

    NodeChildProcess.execFileSync("git", ["init", "-q"], { cwd: repo });
    NodeChildProcess.execFileSync("git", ["config", "user.email", "test@example.invalid"], {
      cwd: repo,
    });
    NodeChildProcess.execFileSync("git", ["config", "user.name", "Test"], { cwd: repo });
    NodeChildProcess.execFileSync("git", ["add", "."], { cwd: repo });
    NodeChildProcess.execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: repo });

    NodeFS.writeFileSync(
      NodePath.join(bin, "op"),
      [
        "#!/usr/bin/env bash",
        'if [[ "$2" == *"App Store Connect API Key/notesPlain" ]]; then',
        '  printf -- "-----BEGIN PRIVATE KEY-----\\nfake\\n-----END PRIVATE KEY-----\\n"',
        "else",
        '  printf "fake-secret\\n"',
        "fi",
      ].join("\n"),
      { mode: 0o755 },
    );
    NodeFS.writeFileSync(
      NodePath.join(bin, "xcodebuild"),
      "#!/usr/bin/env bash\necho Xcode 26.6\n",
      { mode: 0o755 },
    );
    NodeFS.writeFileSync(
      NodePath.join(bin, "npx"),
      [
        "#!/usr/bin/env bash",
        'echo "npx $*" >> "$HARNESS_LOG"',
        'if [[ "$*" == *"fingerprint:generate"* ]]; then',
        `  printf '{"hash":"%s"}\\n' ${JSON.stringify(options.localFp)}`,
        "  exit 0",
        "fi",
        'if [[ "$*" == *"build:list"* ]]; then',
        '  printf "[]\\n"',
        "  exit 0",
        "fi",
        'if [[ "$*" == *"submit"* ]]; then',
        `  exit ${options.submitExitCode ?? 0}`,
        "fi",
        "exit 0",
      ].join("\n"),
      { mode: 0o755 },
    );

    const fpCache = NodePath.join(home, "Library/Caches/t3code-fork-release/ios-fingerprint");
    if (options.cachedFp) {
      NodeFS.mkdirSync(NodePath.dirname(fpCache), { recursive: true });
      NodeFS.writeFileSync(fpCache, `${options.cachedFp.value}\n`);
      const mtimeSeconds =
        NodeFS.statSync(fpCache).mtimeMs / 1_000 - options.cachedFp.ageDays * 86_400;
      NodeFS.utimesSync(fpCache, mtimeSeconds, mtimeSeconds);
    }

    const result = NodeChildProcess.spawnSync(
      "zsh",
      [NodePath.join(repo, "scripts/fork/mobile-release.sh")],
      {
        cwd: repo,
        encoding: "utf8",
        env: {
          ...process.env,
          HOME: home,
          HARNESS_LOG: logPath,
          PATH: `${bin}:${process.env.PATH ?? ""}`,
        },
      },
    );

    return {
      status: result.status,
      stderr: result.stderr,
      calls: NodeFS.existsSync(logPath)
        ? NodeFS.readFileSync(logPath, "utf8").trim().split("\n")
        : [],
      savedFp: NodeFS.existsSync(fpCache) ? NodeFS.readFileSync(fpCache, "utf8").trim() : null,
      easJsonAfter: NodeFS.readFileSync(NodePath.join(repo, "apps/mobile/eas.json"), "utf8"),
      originalEasJson,
    };
  } finally {
    NodeFS.rmSync(root, { recursive: true, force: true });
  }
}

describe("scripts/fork/mobile-release.sh", () => {
  it("waits for eas submit and keeps the old fingerprint and clean eas.json on failure", () => {
    const out = runMobileReleaseHarness({
      localFp: "fp-new",
      cachedFp: { value: "fp-old", ageDays: 1 },
      submitExitCode: 1,
    });
    expect(out.status).not.toBe(0);
    const submitCall = out.calls.find((line) => line.includes(" submit "));
    expect(submitCall).toBeDefined();
    expect(submitCall).toContain("--wait");
    expect(submitCall).not.toContain("--no-wait");
    expect(out.savedFp).toBe("fp-old");
    expect(out.easJsonAfter).toBe(out.originalEasJson);
  });

  it("rebuilds natively when a matching cached fingerprint is 61 days old", () => {
    const out = runMobileReleaseHarness({
      localFp: "fp-same",
      cachedFp: { value: "fp-same", ageDays: 61 },
      submitExitCode: 0,
    });
    expect(out.status).toBe(0);
    expect(out.calls).toContain("build-local");
    expect(out.calls.some((line) => line.includes(" submit "))).toBe(true);
    expect(out.calls.some((line) => line.includes(" update "))).toBe(false);
    expect(out.savedFp).toBe("fp-same");
  });

  it("sends an OTA update when a matching cached fingerprint is fresh", () => {
    const out = runMobileReleaseHarness({
      localFp: "fp-same",
      cachedFp: { value: "fp-same", ageDays: 10 },
      submitExitCode: 0,
    });
    expect(out.status).toBe(0);
    expect(out.calls.some((line) => line.includes(" update "))).toBe(true);
    expect(out.calls).not.toContain("build-local");
  });
});
