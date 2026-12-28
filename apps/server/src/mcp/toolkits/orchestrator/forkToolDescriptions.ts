import type * as Tool from "effect/ai/Tool";

function replaceOnce<T extends Tool.Any>(tool: T, anchor: string, text: string): T {
  const description = tool.description ?? "";
  const at = description.indexOf(anchor);
  if (at === -1 || at !== description.lastIndexOf(anchor)) {
    throw new Error(`Expected exactly one description anchor for ${tool.name}: ${anchor}`);
  }

  return Object.assign(Object.create(Object.getPrototypeOf(tool)), tool, {
    description: description.slice(0, at) + text + description.slice(at + anchor.length),
  });
}

const insertAfter = <T extends Tool.Any>(tool: T, anchor: string, addition: string): T =>
  replaceOnce(tool, anchor, anchor + addition);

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

/** A card stays open after the call, so what upstream says the call returns arrives later. */
export const forkRequestSecretDescription = <T extends Tool.Any>(tool: T): T =>
  insertAfter(
    replaceOnce(
      tool,
      'Returns one-use `secretRef`, or `delivery: "file"` a file',
      'First check the vaults and sessions you can use. Returns at once and the card stays open: keep working, then end the turn. A later message brings a one-use `secretRef`, or for `delivery: "file"` a file',
    ),
    '"$(cat <file>)"`. ',
    "Same `label` again revises the open card. Withdraw: `t3_update_request`. ",
  );
