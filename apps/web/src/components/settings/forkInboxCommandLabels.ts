import type { KeybindingCommand } from "@t3tools/contracts/keybindings";
import { msg } from "gt-react";

export const FORK_INBOX_COMMAND_LABELS: Readonly<
  Record<Extract<KeybindingCommand, `inbox.${string}`>, string>
> = {
  "inbox.filter": msg("Inbox: Filter"),
  "inbox.gotIt": msg("Inbox: Got It"),
  "inbox.lowerPriority": msg("Inbox: Lower Priority"),
  "inbox.lessLikeThis": msg("Inbox: Less Like This"),
  "inbox.moreLikeThis": msg("Inbox: More Like This"),
  "inbox.feedback": msg("Inbox: More or Less Like This"),
  "inbox.write": msg("Inbox: Write a Reply"),
  "inbox.undo": msg("Inbox: Undo"),
  "inbox.openRequest": msg("Thread: Open First Request"),
};
