// fork: live-turn-guard -- keep user and automated turns running on a live Claude process across
// global user MCP server, skill switch, or T3 bearer token changes while background or scheduled
// work is active, and surface a one-time notice per settings change when user turns defer new tools.
// oxlint-disable-next-line effecttsgo/node-builtin-import -- synchronous SHA-256 digest for query policy comparison
import * as NodeCrypto from "node:crypto";

export const FORK_DEFERRED_TOOL_SETTINGS_NOTICE =
  "New tool settings will load when background work finishes.";

interface ParsedBackgroundPolicy {
  readonly environment: unknown;
  readonly runtimePolicy: unknown;
  readonly mcpServers: Record<string, unknown> | undefined;
  readonly sdkSettings: unknown;
}

const parsePolicy = (policyKey: string): ParsedBackgroundPolicy | undefined => {
  try {
    const parsed = JSON.parse(policyKey) as Record<string, unknown>;
    const mcpServers = parsed.mcpServers as Record<string, unknown> | undefined;
    return {
      environment: parsed.environment,
      runtimePolicy: parsed.runtimePolicy,
      mcpServers,
      sdkSettings: parsed.sdkSettings,
    };
  } catch {
    return undefined;
  }
};

const t3ServerIdentity = (mcpServers: Record<string, unknown> | undefined) => {
  const t3Server = mcpServers?.["t3-code"] as
    | { readonly type?: unknown; readonly url?: unknown }
    | undefined;
  return t3Server === undefined ? undefined : { type: t3Server.type, url: t3Server.url };
};

const coreBackgroundPolicy = (policyKey: string): string | undefined => {
  const parsed = parsePolicy(policyKey);
  if (parsed === undefined) return undefined;
  return JSON.stringify({
    environment: parsed.environment,
    runtimePolicy: parsed.runtimePolicy,
    t3Server: t3ServerIdentity(parsed.mcpServers),
  });
};

const toolSettingsKey = (policyKey: string): string | undefined => {
  const parsed = parsePolicy(policyKey);
  if (parsed === undefined) return undefined;
  const userServers =
    parsed.mcpServers === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(parsed.mcpServers)
            .filter(([name]) => name !== "t3-code")
            .sort(([a], [b]) => a.localeCompare(b)),
        );
  return JSON.stringify({
    mcpServers: userServers,
    sdkSettings: parsed.sdkSettings,
  });
};

export function forkBackgroundWorkPolicyMatches(existingKey: string, nextKey: string): boolean {
  if (existingKey === nextKey) return true;
  const existingCore = coreBackgroundPolicy(existingKey);
  return existingCore !== undefined && existingCore === coreBackgroundPolicy(nextKey);
}

/** True when global MCP servers or skill switches drifted (ignoring T3 bearer token rotations). */
export function forkDeferredToolSettingsChanged(existingKey: string, nextKey: string): boolean {
  if (existingKey === nextKey) return false;
  const existingTools = toolSettingsKey(existingKey);
  const nextTools = toolSettingsKey(nextKey);
  return existingTools !== undefined && nextTools !== undefined && existingTools !== nextTools;
}

const pendingDeferredNotices = new WeakMap<object, string>();
const noticedToolSettingsKeys = new WeakMap<object, string>();

/** Queues a one-time notice per distinct tool-settings change on a reused live Claude process. */
export function rememberForkDeferredToolNotice(
  session: object,
  createdBy: "user" | "agent" | "system",
  existingKey: string,
  nextKey: string,
): void {
  if (createdBy !== "user" || !forkDeferredToolSettingsChanged(existingKey, nextKey)) return;
  const nextTools = toolSettingsKey(nextKey);
  if (nextTools === undefined || noticedToolSettingsKeys.get(session) === nextTools) return;
  noticedToolSettingsKeys.set(session, nextTools);
  pendingDeferredNotices.set(session, FORK_DEFERRED_TOOL_SETTINGS_NOTICE);
}

export function takeForkDeferredToolNotice(session: object): string | undefined {
  const notice = pendingDeferredNotices.get(session);
  if (notice !== undefined) pendingDeferredNotices.delete(session);
  return notice;
}

/** Short digest of `botInstructions` so an idle warm Claude bot process refreshes when its charter or brief changes. */
export function forkBotInstructionsDigest(botInstructions: string): string {
  return NodeCrypto.createHash("sha256").update(botInstructions).digest("hex").slice(0, 16);
}
