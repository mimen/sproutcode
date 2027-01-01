// fork: comma-drafts. When what the user typed about a draft may send it. Pure, and it takes no claim
// from the agent: whether the words mean yes is the agent's to read, everything else is decided here.
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxTalkMessage } from "@t3tools/contracts/forkInboxTalk";
import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";

import {
  currentDraft,
  isOpen,
  isShownDraft,
  settlingWords,
  talkRevision,
} from "../orchestration-v2/ForkInboxTalk.ts";
import type { CommaDraftItem } from "./commaDraftStatus.ts";

export const GO_AHEAD_REFUSALS = {
  closed: "This draft was sent, closed or replaced, or is not this thread's.",
  taken: "The user took this draft into a thread of their own.",
  noWords: "The user has not written anything about this draft that you have not dealt with.",
  used: "What the user wrote was already used for one send. Never send on it again.",
  notUser: "Those words did not come from the user's own app.",
  late: "They wrote this more than 15 minutes ago, ask them to press Send.",
  otherRun: "The user's words are not with this run, or they wrote more that you have not read.",
  unseen: "T3 cannot tell which text the user had in front of them.",
  changed: "The draft changed after the user wrote, and not only by you in this run.",
  recipients: "The draft now goes to someone the card did not show.",
  files: "The new draft lacks a file the user saw on it.",
} as const;

/** A message to a person never goes out late, such as after hours behind other work. */
const GO_AHEAD_MS = 15 * 60_000;

interface GoAhead {
  readonly words: ForkInboxTalkMessage;
  readonly text: string;
  readonly subject?: string | undefined;
}

/** The card an agent means, which may have replaced the one it names. */
export const goAheadCard = (cards: ReadonlyArray<CommaDraftItem>, requestId: string) => {
  const named = cards.find(({ id }) => id === requestId);
  return named && currentDraft(cards, named);
};

export function readGoAhead(facts: {
  /** Every draft of the calling thread. */
  readonly cards: ReadonlyArray<CommaDraftItem>;
  readonly card: CommaDraftItem | undefined;
  /** The user's last words on the card, as the thread has them. */
  readonly message: OrchestrationV2ConversationMessage | undefined;
  readonly runId: RunId;
  /** The run that has read those words. */
  readonly wordsRunId: RunId | undefined;
  readonly nowMs: number;
}): GoAhead | { readonly refused: string } {
  const { cards, card, message, runId } = facts;
  const refuse = (why: keyof typeof GO_AHEAD_REFUSALS) => ({ refused: GO_AHEAD_REFUSALS[why] });
  if (!card || !isOpen(card)) return refuse("closed");
  if (card.forkThreadId) return refuse("taken");
  const words = settlingWords(card);
  // Words carried over from a question this draft answers are no longer awaited, so they do not count.
  if (!words || card.forkTalk?.awaiting !== words.id) return refuse("noWords");
  if (cards.some(({ goAhead }) => goAhead?.messageId === words.id)) return refuse("used");
  if (
    message?.id !== words.id ||
    message.createdBy !== "user" ||
    (message.creationSource !== "web" && message.creationSource !== "mobile") ||
    message.senderThreadId ||
    message.linkedSender ||
    message.scheduledTaskId
  )
    return refuse("notUser");
  // The server stamped `at` when the words arrived. One it cannot read counts as late.
  if (!(facts.nowMs - Date.parse(words.at) <= GO_AHEAD_MS)) return refuse("late");
  if (facts.wordsRunId !== runId) return refuse("otherRun");
  const { draft: shown, revision } = words;
  if (!shown) return refuse("unseen");
  if (revision === talkRevision(card))
    return isShownDraft(card, shown)
      ? { words, text: shown.text, subject: shown.subject }
      : refuse("changed");

  // Comma can keep a draft's id when its text is replaced, so versions go by their order.
  const versions = cards
    .filter(({ forkTalk }) => forkTalk?.id === card.forkTalk?.id)
    .toSorted((left, right) => left.ordinal - right.ordinal);
  const seen = versions[revision - 1];
  const since = versions.slice(revision);
  if (
    !seen ||
    versions.length !== talkRevision(card) ||
    since.at(-1)?.id !== card.id ||
    !isShownDraft(seen, shown) ||
    // `kept` marks a card the user edited or reopened.
    since.some((version) => version.runId !== runId || version.kept !== undefined)
  )
    return refuse("changed");
  const sameList = (
    left: ReadonlyArray<string> | undefined,
    right: ReadonlyArray<string> | undefined,
  ) => {
    const a = left ?? [];
    const b = right ?? [];
    return (
      a.length === b.length &&
      a.every((entry, index) => entry.trim().toLowerCase() === b[index]!.trim().toLowerCase())
    );
  };
  if (
    seen.conversationId !== card.conversationId ||
    seen.platform !== card.platform ||
    seen.recipientName !== card.recipientName ||
    seen.recipientAddress !== card.recipientAddress ||
    (seen.fromAccount ?? "") !== (card.fromAccount ?? "") ||
    !sameList(seen.to, card.to) ||
    !sameList(seen.cc, card.cc)
  )
    return refuse("recipients");
  if (seen.attachments.some((name) => !card.attachments.includes(name))) return refuse("files");
  return { words, text: card.text, subject: card.subject };
}
