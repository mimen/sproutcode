import { assert, describe, it } from "@effect/vitest";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";

import * as ClaudeAdapter from "./ClaudeAdapter.ts";

const CLAUDE_TEST_MODEL_SELECTION: ModelSelection = {
  instanceId: ClaudeAdapter.CLAUDE_DEFAULT_INSTANCE_ID,
  model: "claude-sonnet-4-6",
  options: [{ id: "effort", value: "ultrathink" }],
};

describe("ClaudeAdapter query policy, launch args, MCP config & redaction", () => {
  it("routes Claude questions through the Inbox only with T3 MCP", () => {
    const options = (mcp: boolean) =>
      ClaudeAdapter.makeClaudeQueryOptions({
        modelSelection: CLAUDE_TEST_MODEL_SELECTION,
        nativeThreadId: "native-thread-claude-inbox",
        botInstructions: "Review the album.",
        resume: false,
        cwd: "/workspace",
        ...(mcp
          ? { mcpServers: { "t3-code": { type: "http" as const, url: "http://127.0.0.1/mcp" } } }
          : {}),
        environment: {},
      });
    assert.include(options(true).disallowedTools ?? [], "AskUserQuestion");
    assert.isUndefined(options(false).disallowedTools);
    const prompt = (options(true).systemPrompt as { readonly append?: string }).append ?? "";
    assert.include(prompt, "t3_ask_user");
    assert.isAbove(prompt.indexOf("Review the album."), prompt.indexOf("t3_ask_user"));
    assert.equal((options(true).systemPrompt as { readonly snapshot?: boolean }).snapshot, false);

    const plainOptions = ClaudeAdapter.makeClaudeQueryOptions({
      modelSelection: CLAUDE_TEST_MODEL_SELECTION,
      nativeThreadId: "native-thread-claude-plain",
      resume: false,
      cwd: "/workspace",
      environment: {},
    });
    assert.isUndefined((plainOptions.systemPrompt as { readonly snapshot?: boolean }).snapshot);
  });

  it("changes Claude's query policy key when botInstructions change so idle bots refresh", () => {
    const queryPolicy = {
      permissionMode: "bypassPermissions" as const,
      allowDangerouslySkipPermissions: true as const,
      installPermissionCallback: false,
    };
    const plain = ClaudeAdapter.claudeEffectiveQueryPolicyKey(queryPolicy, {});
    const v1 = ClaudeAdapter.claudeEffectiveQueryPolicyKey(
      queryPolicy,
      {},
      undefined,
      "<bot>charter v1</bot>",
    );
    const v1Again = ClaudeAdapter.claudeEffectiveQueryPolicyKey(
      queryPolicy,
      {},
      undefined,
      "<bot>charter v1</bot>",
    );
    const v2 = ClaudeAdapter.claudeEffectiveQueryPolicyKey(
      queryPolicy,
      {},
      undefined,
      "<bot>charter v2 with t3_user_task_give</bot>",
    );

    assert.equal(
      ClaudeAdapter.claudeEffectiveQueryPolicyKey(queryPolicy, {}, undefined, undefined),
      plain,
    );
    assert.equal(v1, v1Again);
    assert.notEqual(v1, plain);
    assert.notEqual(v1, v2);
  });
});
