import type { KeybindingRule } from "@t3tools/contracts/keybindings";

const onPage = "inboxPageOpen && !editableFocus";
/** Only an update has these. On a request the same keys do nothing, so none leaves a rating. */
const onUpdate = "inboxUpdateOpen && !editableFocus";

export const FORK_INBOX_KEYBINDINGS: readonly KeybindingRule[] = [
  { key: "f", command: "inbox.filter", when: onPage },
  { key: "a", command: "inbox.write", when: onPage },
  { key: "z", command: "inbox.undo", when: onPage },
  { key: "space", command: "inbox.gotIt", when: onUpdate },
  { key: "p", command: "inbox.lowerPriority", when: onUpdate },
  { key: "l", command: "inbox.lessLikeThis", when: onUpdate },
  { key: "mod+alt+r", command: "inbox.openRequest", when: "!terminalFocus && !previewFocus" },
  { key: "m", command: "inbox.moreLikeThis", when: onUpdate },
  { key: "r", command: "inbox.feedback", when: onPage },
];
