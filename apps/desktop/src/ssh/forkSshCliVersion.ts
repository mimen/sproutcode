declare const __T3CODE_FORK_UPSTREAM_CLI_VERSION__: string | undefined;

/**
 * Resolves the upstream `t3` CLI version to download on remote SSH hosts (X1).
 * SproutCode builds carry fork-only version numbers that do not exist on upstream GitHub
 * releases; `release.sh` stamps the newest merged upstream nightly tag at build time.
 */
export function forkSshCliVersion(appVersion: string, env: NodeJS.ProcessEnv): string {
  const fromEnv = env.T3CODE_FORK_UPSTREAM_CLI_VERSION?.trim();
  if (fromEnv) return fromEnv;
  const fromBuild =
    typeof __T3CODE_FORK_UPSTREAM_CLI_VERSION__ === "string"
      ? __T3CODE_FORK_UPSTREAM_CLI_VERSION__.trim()
      : "";
  return fromBuild || appVersion;
}
