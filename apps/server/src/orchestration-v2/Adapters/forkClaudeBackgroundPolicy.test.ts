import { assert, describe, it } from "@effect/vitest";

import {
  FORK_DEFERRED_TOOL_SETTINGS_NOTICE,
  forkBackgroundWorkPolicyMatches,
  forkDeferredToolSettingsChanged,
  rememberForkDeferredToolNotice,
  takeForkDeferredToolNotice,
} from "./forkClaudeBackgroundPolicy.ts";

const makeKey = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    environment: '["CLAUDE_ACCOUNT=1"]',
    runtimePolicy: '{"permissionMode":"bypassPermissions","cwd":"/repo"}',
    mcpServers: {
      "t3-code": {
        type: "http",
        url: "http://127.0.0.1:4200/mcp",
        headers: { Authorization: "Bearer old-token" },
      },
    },
    sdkSettings: undefined,
    ...overrides,
  });

describe("forkBackgroundWorkPolicyMatches", () => {
  it("allows reusing a live Claude process across global MCP, skill, and bearer changes for all turns", () => {
    const existing = makeKey();
    const withNewUserMcpAndSkill = makeKey({
      mcpServers: {
        "cua-driver": { type: "stdio", command: "cua-driver" },
        "t3-code": {
          type: "http",
          url: "http://127.0.0.1:4200/mcp",
          headers: { Authorization: "Bearer new-token" },
        },
      },
      sdkSettings: { disableSkillNames: ["example"] },
    });

    assert.isTrue(forkBackgroundWorkPolicyMatches(existing, withNewUserMcpAndSkill));
    assert.isTrue(forkDeferredToolSettingsChanged(existing, withNewUserMcpAndSkill));

    const bearerOnly = makeKey({
      mcpServers: {
        "t3-code": {
          type: "http",
          url: "http://127.0.0.1:4200/mcp",
          headers: { Authorization: "Bearer rotated-token" },
        },
      },
    });
    assert.isTrue(forkBackgroundWorkPolicyMatches(existing, bearerOnly));
    assert.isFalse(forkDeferredToolSettingsChanged(existing, bearerOnly));
  });

  it("refuses reuse when runtimePolicy, environment, or the T3 MCP endpoint changed", () => {
    const existing = makeKey();
    assert.isFalse(
      forkBackgroundWorkPolicyMatches(
        existing,
        makeKey({ runtimePolicy: '{"permissionMode":"plan","cwd":"/repo"}' }),
      ),
    );
    assert.isFalse(
      forkBackgroundWorkPolicyMatches(existing, makeKey({ environment: '["CLAUDE_ACCOUNT=2"]' })),
    );
    assert.isFalse(
      forkBackgroundWorkPolicyMatches(
        existing,
        makeKey({
          mcpServers: {
            "t3-code": {
              type: "http",
              url: "http://127.0.0.1:4201/mcp",
              headers: { Authorization: "Bearer old-token" },
            },
          },
        }),
      ),
    );
  });

  it("queues one deferred tool-settings notice per distinct drift on user turns only", () => {
    const session = {};
    const existing = makeKey();
    const firstDrift = makeKey({
      mcpServers: {
        "cua-driver": { type: "stdio", command: "cua-driver" },
        "t3-code": {
          type: "http",
          url: "http://127.0.0.1:4200/mcp",
          headers: { Authorization: "Bearer old-token" },
        },
      },
    });
    const secondDrift = makeKey({
      mcpServers: {
        "cua-driver": { type: "stdio", command: "cua-driver", args: ["--legacy-mcp"] },
        "t3-code": {
          type: "http",
          url: "http://127.0.0.1:4200/mcp",
          headers: { Authorization: "Bearer old-token" },
        },
      },
    });
    const bearerOnly = makeKey({
      mcpServers: {
        "t3-code": {
          type: "http",
          url: "http://127.0.0.1:4200/mcp",
          headers: { Authorization: "Bearer rotated" },
        },
      },
    });

    // Automated turns and bearer-only rotations stay quiet.
    rememberForkDeferredToolNotice(session, "agent", existing, firstDrift);
    assert.isUndefined(takeForkDeferredToolNotice(session));
    rememberForkDeferredToolNotice(session, "user", existing, bearerOnly);
    assert.isUndefined(takeForkDeferredToolNotice(session));

    // First user turn after drift gets the notice once; a repeat with the same drift stays quiet.
    rememberForkDeferredToolNotice(session, "user", existing, firstDrift);
    assert.equal(takeForkDeferredToolNotice(session), FORK_DEFERRED_TOOL_SETTINGS_NOTICE);
    assert.isUndefined(takeForkDeferredToolNotice(session));
    rememberForkDeferredToolNotice(session, "user", existing, firstDrift);
    assert.isUndefined(takeForkDeferredToolNotice(session));

    // A newer tool-settings change notifies once again.
    rememberForkDeferredToolNotice(session, "user", existing, secondDrift);
    assert.equal(takeForkDeferredToolNotice(session), FORK_DEFERRED_TOOL_SETTINGS_NOTICE);
  });
});
