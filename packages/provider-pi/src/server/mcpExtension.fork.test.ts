import { assert, it } from "vite-plus/test";

import { loadMcpBridge } from "./mcpBridge.testkit.ts";
import { piBotPrompt } from "./mcpExtensionSource.ts";

it("gives a bot thread its block from the next turn on, and takes it back", async () => {
  const bridge = await loadMcpBridge();
  const told = async (bot: string) => {
    const [, command, args = ""] = /^(\S+) ?(.*)$/.exec(piBotPrompt(bot))!;
    await bridge.commands.get(command!)!(args);
    const result = await bridge.handlers.get("before_agent_start")!(
      { systemPrompt: "base" },
      { ui: { notify: assert.fail } },
    );
    return result!.systemPrompt;
  };
  const block = '<bot id="news">\nAsk "early".\n</bot>';
  assert.isTrue((await told(block)).endsWith(`\n\n${block}`));
  assert.notInclude(await told(""), "<bot");
});
