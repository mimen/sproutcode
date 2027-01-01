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
    insertAfter(
      replaceOnce(
        replaceOnce(
          tool,
          "Ask for secrets in a private card, one value per",
          // fork: access-card
          'Ask for access only the user can give, in a private card: a password, key or code, or, for what you cannot do with a value, a press (phone approval, unlock, Mac permission, captcha: `card.enter: "none"`). `label` is the service or machine, `reason` one short line: the account or the job. One value per',
        ),
        'Returns one-use `secretRef`, or `delivery: "file"` a file',
        'First check the vaults and sessions you can use. Returns at once and the card stays open: keep working, then end the turn. A later message brings the press, a one-use `secretRef`, or for `delivery: "file"` a file',
      ),
      '"$(cat <file>)"`. ',
      "Act on it, then close the card with `t3_update_request` settledAs, or change it with `requestId`: an error, or the next step of the same sign-in. Withdraw: `t3_update_request`. ",
    ),
    "Never from an old thread.",
    ' First check the vaults, open sessions and files this thread saved in the last 24 hours. Ask for the value if you can enter it yourself, and for a press only if nobody but the user can do it. Start nothing that expires until they press. The card stays open, so keep working and then end your turn. A machine password: delivery "file" and, if you have checked that you can write to a shared password vault, saveIn with it first. Without such a vault leave saveIn out. Card or ID details put "once" first. For a login they may already have, set vault true.',
  );
