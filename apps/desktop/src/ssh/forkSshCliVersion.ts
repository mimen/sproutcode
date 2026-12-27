declare const __T3CODE_FORK_UPSTREAM_CLI_VERSION__: string | undefined;

/**
 * Resolve the upstream `t3` CLI version for SSH hosts so fork-only versions do not 404 upstream.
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
