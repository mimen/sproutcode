import * as Tool from "effect/ai/Tool";
import { expect, it } from "vite-plus/test";

import {
  forkRequestSecretDescription,
  forkScheduleTaskDescription,
  forkThreadSendDescription,
} from "./forkToolDescriptions.ts";
import { OrchestratorToolkit } from "./tools.ts";

it("describes the scheduling gate and bot inbox in the advertised tools", () => {
  expect(OrchestratorToolkit.tools.schedule_task.description).toContain(
    "`sendMode=auto` steers. Optional `gateScript` runs a shell check first: the run starts only on exit 0; non-zero, crash, or timeout skips it. `scheduledTaskId`",
  );
  expect(OrchestratorToolkit.tools.t3_thread_send.description).toContain(
    "`restart`: interrupt, restart. `inbox`: leave it for a bot thread's next run without starting one. A send",
  );
});

it("says that a secure card stays open and answers later", () => {
  const { description } = OrchestratorToolkit.tools.request_secret;
  expect(description).toContain("Returns at once and the card stays open");
  expect(description).toContain("Withdraw: `t3_update_request`. Asked how: call now.");
  expect(description).not.toContain("Returns one-use");
});

it("rejects a rewritten description when the insertion point disappears", () => {
  const tool = Tool.make("changed_tool", { description: "Changed upstream description." });

  expect(() => forkScheduleTaskDescription(tool)).toThrow("description anchor");
  expect(() => forkThreadSendDescription(tool)).toThrow("description anchor");
  expect(() => forkRequestSecretDescription(tool)).toThrow("description anchor");
});
