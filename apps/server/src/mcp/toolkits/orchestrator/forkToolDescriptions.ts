import type * as Tool from "effect/ai/Tool";

function insertAfter<T extends Tool.Any>(tool: T, anchor: string, addition: string): T {
  const description = tool.description ?? "";
  const at = description.indexOf(anchor);
  if (at === -1 || at !== description.lastIndexOf(anchor)) {
    throw new Error(`Expected exactly one description anchor for ${tool.name}: ${anchor}`);
  }

  const end = at + anchor.length;
  return Object.assign(Object.create(Object.getPrototypeOf(tool)), tool, {
    description: description.slice(0, end) + addition + description.slice(end),
  });
}

export const forkScheduleTaskDescription = <T extends Tool.Any>(tool: T): T =>
  insertAfter(
    tool,
    "`sendMode=auto` steers. ",
    "Optional `gateScript` runs a shell check first: the run starts only on exit 0; non-zero, crash, or timeout skips it. ",
  );

export const forkThreadSendDescription = <T extends Tool.Any>(tool: T): T =>
  insertAfter(
    tool,
    "`restart`: interrupt, restart. ",
    "`inbox`: leave it for a bot thread's next run without starting one. ",
  );
