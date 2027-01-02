import {
  type ForkInboxShownDraft,
  type ForkInboxTalk,
  type ForkInboxTalkSend,
  forkInboxHandled,
} from "@t3tools/contracts/forkInboxTalk";
import {
  type MessageId,
  type RuntimeRequestId,
  type ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2Command,
  OrchestrationV2ConversationMessage,
  OrchestrationV2DomainEvent,
  OrchestrationV2Run,
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import { FORK_PRESSED_HEADING } from "@t3tools/contracts/forkInvite";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { forkBotOriginRun } from "./ForkBotLimits.ts";
import { changedTimes } from "./ForkInboxCalendar.ts";
import { clashOrder, wordsOnClash } from "./ForkInboxClash.ts";
import { inviteOrder, pressedOnInvite, wordsOnInvite } from "./ForkInboxInvite.ts";
import { inboxDraftTitle, inboxQuestionTitle } from "./ForkInboxTitles.ts";
import type {
  ProjectionRecordField,
  ProjectionRecordFilter,
  ProjectionRecords,
  ProjectionStoreV2Shape,
} from "./ProjectionStore.ts";

/**
 * Fork: what typing about an Inbox item does to it. The item stays open and is with its bot, which
 * settles or rewrites it. Whatever becomes of the bot's run, the item comes back. The whole state
 * sits on the item, so it needs no table and survives a restart.
 */

type Event = Omit<OrchestrationV2DomainEvent, "id">;
type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
type DraftItem = Extract<OrchestrationV2TurnItem, { type: "comma_draft" }>;
export type TalkItem = QuestionItem | DraftItem;
type Store = Pick<
  ProjectionStoreV2Shape,
  "getThreadRecords" | "getTurnItem" | "getRuntimeResponseContext" | "getMessagesById"
>;

/** Reads a thread's records, from the store or through the service that owns threads. */
interface RecordReader<E> {
  readonly getThreadRecords: <K extends ProjectionRecordField>(
    threadId: ThreadId,
    fields: ReadonlyArray<K>,
    filter?: ProjectionRecordFilter,
  ) => Effect.Effect<ProjectionRecords<K>, E>;
}

const DRAFT = "comma-draft:";

export const isDraftKey = (key: string) => key.startsWith(DRAFT);
/** Nobody is at work on it any more. A held run starts only when the user resumes the queue. */
const isOver = (run: OrchestrationV2Run) =>
  (run.status === "queued" && run.queueHeld === true) ||
  run.status === "completed" ||
  run.status === "interrupted" ||
  run.status === "failed" ||
  run.status === "cancelled" ||
  run.status === "rolled_back";

export const talkRevision = (item: TalkItem) =>
  item.type === "comma_draft"
    ? (item.forkTalk?.drafts?.length ?? 0) + 1
    : (item.questions[0]?.forkRevision ?? 1);

export const talkTitle = (item: TalkItem) =>
  item.type === "comma_draft"
    ? inboxDraftTitle({ ...item, subject: item.subject ?? null, title: item.forkTitle })
    : item.questions[0]
      ? inboxQuestionTitle(item.questions[0])
      : "";

const lastFromUser = (talk: ForkInboxTalk | undefined) =>
  talk?.messages.findLast((message) => message.from === "user");

export const updatedTalkItem = (item: TalkItem, now: DateTime.Utc): Event => ({
  type: "turn-item.updated",
  threadId: item.threadId,
  ...(item.nodeId ? { nodeId: item.nodeId } : {}),
  ...(item.runId ? { runId: item.runId } : {}),
  occurredAt: now,
  payload: { ...item, updatedAt: now },
});

/** The card that now stands for a draft its bot has replaced since, in this thread. */
export const currentDraft = (drafts: readonly OrchestrationV2TurnItem[], from: DraftItem) => {
  if (from.draftStatus !== "superseded") return from;
  const talkId = from.forkTalk?.id;
  return (
    drafts.findLast(
      (item): item is DraftItem =>
        item.type === "comma_draft" &&
        item.draftStatus !== "superseded" &&
        item.conversationId === from.conversationId &&
        (talkId === undefined || item.forkTalk?.id === talkId),
    ) ?? from
  );
};

export const findTalkItem = Effect.fn("ForkInboxTalk.find")(function* (
  threadId: ThreadId,
  target: Pick<ForkInboxTalkSend, "requestId" | "itemId">,
  store: Omit<Store, "getMessagesById">,
) {
  const { requestId, itemId } = target;
  if (isDraftKey(requestId)) {
    const item = yield* store.getTurnItem({ threadId, itemId: TurnItemId.make(requestId) });
    if (item?.type !== "comma_draft") return undefined;
    if (item.draftStatus !== "superseded") return item;
    const { turnItems } = yield* store.getThreadRecords(threadId, ["turnItems"], {
      turnItemTypes: ["comma_draft"],
      messageRoles: [],
    });
    return currentDraft(turnItems, item);
  }
  const { item } = yield* store.getRuntimeResponseContext(threadId, requestId);
  if (item?.type === "user_input_request")
    return item.questions[0]?.forkRevision ? item : undefined;
  if (itemId === undefined) return undefined;
  const { turnItems } = yield* store.getThreadRecords(threadId, ["turnItems"], {
    turnItemTypes: ["user_input_request"],
    turnItemStatuses: ["waiting"],
    messageRoles: [],
  });
  return turnItems.findLast(
    (candidate): candidate is QuestionItem =>
      candidate.type === "user_input_request" &&
      candidate.questions[0]?.forkReportItemId === itemId,
  );
});

const talkKey = (item: TalkItem) => (item.type === "comma_draft" ? item.id : item.requestId);

/** The label tells a bot which item and which version, and that the words were typed, not picked. */
function messageText(item: TalkItem, send: ForkInboxTalkSend, open: boolean) {
  const revision = talkRevision(item);
  const seen = send.revision ?? revision;
  const parts = [
    "Inbox reply",
    talkTitle(item).replace(/\s+/g, " "),
    `v${revision}`,
    talkKey(item),
    ...(seen < revision ? [`written about v${seen}`] : []),
    open ? "still open" : "already closed",
  ];
  const words = `[${parts.join(" · ")}]\n${send.text.trim()}`;
  if (send.undo) return words;
  if (item.type !== "comma_draft") {
    const question = open ? item.questions[0] : undefined;
    const isOld = seen < revision;
    return (
      words +
      changedTimes(item.questions[0], send.times) +
      (question?.forkInvite ? wordsOnInvite(question.forkInvite, isOld) : "") +
      (question?.forkClash ? wordsOnClash(question.forkClash, question.options, isOld) : "")
    );
  }
  // The bot wrote the draft and never sees what the user made of it, so it would undo their edits.
  const edited = send.draftText ?? (item.kept === "edited" ? item.text : undefined);
  return edited === undefined
    ? words
    : `${words}\n\n[T3 Code: the user edited the draft. Keep their wording. It now reads:]\n${edited.trim()}`;
}

const UNDO_TEXT =
  "I didn't mean that as settling it. Stop acting on it and undo what you can. Tell me about anything you can't undo. It is open again in my Inbox as it was, so don't ask it a second time.";

/**
 * What a typed message does to its item, and the words its bot gets. Without an item, such as one
 * from before a rollback, the message goes to the bot all the same.
 */
export const sendInboxTalk = Effect.fn("ForkInboxTalk.send")(function* (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
  send: ForkInboxTalkSend,
  store: Store,
) {
  yield* onlyFromUser(command);
  const { threadId } = command;
  const item = yield* findTalkItem(threadId, send, store);
  if (!item) {
    // Words about another thread's request are for that thread, never for the one that shows it.
    if (send.forkAnsweredIn === threadId)
      return yield* Effect.fail("That request belongs to another thread.");
    return { events: [], text: command.text };
  }
  const now = yield* DateTime.now;
  if (send.undo) {
    if (!item.forkSettledAs || !item.forkTalk)
      return yield* Effect.fail("This was not settled from what you typed, or is open again.");
    const events = yield* reopenSettled(item, store, now);
    return {
      events,
      text: messageText(item, { ...send, text: UNDO_TEXT }, true),
    };
  }
  const open = isOpen(item);
  yield* pressedOnInvite(
    item,
    send.pick,
    DateTime.toEpochMillis(now),
    send.text.trim() !== send.pick,
  );
  const order =
    send.pick === undefined
      ? undefined
      : pressOrder(item, send.pick, send.text.trim().slice(send.pick.length).trim());
  if (send.pick !== undefined) {
    if (!order || !open)
      return yield* Effect.fail("This was answered or withdrawn meanwhile. Nothing was sent.");
    if (send.revision !== talkRevision(item))
      return yield* Effect.fail("This changed. Look at it as it is now, then answer.");
    if (item.forkTalk?.waitingSince)
      return yield* Effect.fail("Its bot already has your answer to this.");
    if (!send.text.trim().startsWith(send.pick))
      return yield* Effect.fail("A pressed answer starts with what was pressed.");
  }
  const talk = item.forkTalk ?? { id: talkKey(item), messages: [] };
  const shown =
    item.type === "comma_draft" && send.draft && isShownDraft(item, send.draft)
      ? send.draft
      : undefined;
  const next = yield* askedTalk(command, send, talk, talkRevision(item), now, shown);
  return {
    events: [
      updatedTalkItem(
        { ...item, ...answeredIn(threadId, send.forkAnsweredIn), forkTalk: next },
        now,
      ),
    ],
    text: order === undefined ? messageText(item, send, open) : pressedText(item, send.text, order),
  };
});

/** What a pressed answer allows, for an item that stays open until its bot says what came of it. */
function pressOrder(item: TalkItem, pick: string, words?: string) {
  const question = item.type === "user_input_request" ? item.questions[0] : undefined;
  if (!question?.options.some(({ label }) => label === pick)) return undefined;
  const { forkInvite: invite, forkClash: clash } = question;
  return invite
    ? inviteOrder(invite, pick, { words, open: true })
    : clash && clashOrder(clash, pick, words);
}

/** A press reads as one, and typed words never look like it. */
function pressedText(item: TalkItem, text: string, order: string) {
  const label = [
    "Inbox reply",
    talkTitle(item).replace(/\s+/g, " "),
    `v${talkRevision(item)}`,
    talkKey(item),
    "pressed",
  ];
  return `[${label.join(" · ")}]\n${text.trim()}${FORK_PRESSED_HEADING}${order}`;
}

export const onlyFromUser = (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
) =>
  command.createdBy !== "user" ||
  command.senderThreadId ||
  command.linkedSender ||
  command.guestMessageId ||
  command.scheduledTaskId ||
  command.notification
    ? Effect.fail("Only the user can reply to an Inbox item.")
    : Effect.void;

/** Where an item stands with the user's new words, and with the bot from now on. */
export const askedTalk = Effect.fn("ForkInboxTalk.asked")(function* (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
  send: ForkInboxTalkSend,
  previous: ForkInboxTalk,
  revision: number,
  now: DateTime.Utc,
  shown?: ForkInboxShownDraft,
) {
  if (!send.text.trim() && command.attachments.length === 0)
    return yield* Effect.fail("Write something before sending.");
  const at = DateTime.formatIso(now);
  const { news: _news, unfinished: _unfinished, ...talk } = previous;
  return {
    ...talk,
    messages: [
      {
        id: command.messageId,
        from: "user",
        text: send.text.trim(),
        ...(send.pick === undefined ? {} : { pick: send.pick }),
        // Typed, not arrived: how old a go-ahead is decides whether it may still send a draft.
        at: DateTime.formatIso(DateTime.subtract(now, { milliseconds: send.typedMsAgo ?? 0 })),
        revision: Math.min(send.revision ?? revision, revision),
        ...(command.attachments.length ? { attachments: command.attachments } : {}),
        ...(shown ? { draft: shown } : {}),
      },
    ],
    awaiting: command.messageId,
    waitingSince: at,
  } satisfies ForkInboxTalk;
});

/** Whether a card still says what the user saw. Saving their own edit moves only its version. */
export const isShownDraft = (
  card: Pick<DraftItem, "draftId" | "draftUpdatedAt" | "text" | "subject">,
  shown: ForkInboxShownDraft,
) =>
  card.draftId === shown.draftId &&
  (card.draftUpdatedAt === shown.draftUpdatedAt ||
    (card.text === shown.text && (card.subject ?? "") === (shown.subject ?? "")));

export const isOpen = (item: TalkItem) =>
  item.type === "comma_draft"
    ? item.draftStatus === "open" && !item.forkSettledAs
    : item.status === "waiting";

/** What an item keeps of where the user dealt with it. Dealt with at home, it says nothing. */
export const answeredIn = (owner: ThreadId, where: ThreadId | undefined) => ({
  forkAnsweredIn: where === owner ? undefined : where,
});

/** Puts back a settled item under its own id, with its exchange and its version. */
const reopenSettled = Effect.fn("ForkInboxTalk.reopen")(function* (
  item: TalkItem,
  store: Store,
  now: DateTime.Utc,
) {
  const { forkSettledAs: _settled, ...rest } = item;
  if (item.type === "comma_draft") return [updatedTalkItem(rest as DraftItem, now)];
  const { node, request } = yield* store.getRuntimeResponseContext(item.threadId, item.requestId);
  if (!node || !request) return yield* Effect.fail("This can no longer be taken back.");
  const { questionAnswer: _answer, forkResolvedBy: _by, forkSettledAs: _as, ...question } = item;
  const base = {
    threadId: item.threadId,
    nodeId: node.id,
    ...(node.runId ? { runId: node.runId } : {}),
    occurredAt: now,
  };
  return [
    { ...base, type: "node.updated", payload: { ...node, status: "waiting", completedAt: null } },
    updatedTalkItem({ ...question, status: "waiting", completedAt: null }, now),
    {
      ...base,
      type: "runtime-request.updated",
      payload: { ...request, status: "pending", resolvedAt: null },
    },
  ] satisfies Event[];
});

/** An item its bot did something with. */
export const withHandledTalk = <T extends TalkItem>(item: T, news: "changed" | null): T =>
  item.forkTalk ? { ...item, forkTalk: forkInboxHandled(item.forkTalk, news) } : item;

/** Settles a draft or asks about it. Its text only ever changes through Comma. */
export const answerDraftTalk = Effect.fn("ForkInboxTalk.answerDraft")(function* (
  item: DraftItem | undefined,
  word: {
    readonly settledAs?: string | undefined;
    readonly question?: OrchestrationV2UserInputQuestion | undefined;
  },
) {
  if (!item || !isOpen(item))
    return yield* Effect.fail("That draft was sent, discarded or closed. Nothing changed.");
  if (!item.forkTalk)
    return yield* Effect.fail("The user has not written about that draft. Use t3_comma_draft.");
  const { forkQuestion: _asked, ...draft } = item;
  const { settledAs, question } = word;
  const next: DraftItem = settledAs
    ? { ...draft, forkSettledAs: settledAs }
    : { ...draft, ...(question ? { forkQuestion: question } : {}) };
  return [
    updatedTalkItem(withHandledTalk(next, settledAs ? null : "changed"), yield* DateTime.now),
  ];
});

/** What the user wrote that its bot has not dealt with, for a bot that lost the message itself. */
export function unansweredWords(item: TalkItem) {
  const last = item.forkTalk?.awaiting ? lastFromUser(item.forkTalk) : undefined;
  const order = last?.pick === undefined ? undefined : pressOrder(item, last.pick);
  return order ?? last?.text.slice(0, 1_200);
}

/** The words of the user that a settlement reads, or why there are none to read. */
export const settlingWords = (item: TalkItem) => lastFromUser(item.forkTalk);

/**
 * Another card for the same conversation takes the exchange along, with the text it replaced. A card
 * that is only updated keeps what is on it, since Comma knows nothing of it.
 */
function draftTalk(
  command: Pick<DraftItem, "conversationId" | "draftStatus" | "forkFollows">,
  existing: OrchestrationV2TurnItem | undefined,
  items: readonly OrchestrationV2TurnItem[],
): Pick<DraftItem, "forkTalk" | "forkQuestion" | "forkSettledAs" | "forkFollows" | "forkReplaces"> {
  if (existing) {
    if (existing.type !== "comma_draft") return {};
    const { forkTalk, forkQuestion, forkSettledAs, forkFollows, forkReplaces } = existing;
    return {
      ...(forkFollows ? { forkFollows } : {}),
      ...(forkReplaces ? { forkReplaces } : {}),
      ...(forkTalk ? { forkTalk } : {}),
      ...(forkQuestion && command.draftStatus === "open" ? { forkQuestion } : {}),
      ...(forkSettledAs && command.draftStatus === "open" ? { forkSettledAs } : {}),
    };
  }
  const previous = items
    .filter(
      (item): item is DraftItem =>
        item.type === "comma_draft" && item.conversationId === command.conversationId,
    )
    .toSorted((left, right) => left.ordinal - right.ordinal)
    .at(-1);
  if (
    command.draftStatus !== "open" ||
    previous?.draftStatus !== "superseded" ||
    previous.forkSettledAs
  )
    return {};
  const forkReplaces = [...(previous.forkReplaces ?? []), previous.id];
  // Its bot names the request once. Another draft to the same person can be about anything, so only
  // one that is written on words about this one still carries the request out.
  const goesOn = previous.forkTalk?.waitingSince !== undefined;
  const follows = command.forkFollows ?? (goesOn ? previous.forkFollows : undefined);
  const kept = { forkReplaces, ...(follows ? { forkFollows: follows } : {}) };
  if (!previous.forkTalk) return kept;
  return {
    ...kept,
    forkTalk: {
      ...forkInboxHandled(previous.forkTalk, "changed"),
      drafts: [
        ...(previous.forkTalk.drafts ?? []),
        {
          draftId: previous.draftId,
          text: previous.text,
          ...(previous.subject === undefined ? {} : { subject: previous.subject }),
          ...(previous.forkContext ? { context: previous.forkContext } : {}),
          ...(previous.forkTitle ? { title: previous.forkTitle } : {}),
          at: DateTime.formatIso(previous.startedAt ?? previous.updatedAt),
        },
      ],
    },
  };
}

/**
 * What a draft takes over: from the card it replaces, or from the answered request it carries out,
 * whose place in the Inbox it then has.
 */
export const carriedInboxTalk = Effect.fn("ForkInboxTalk.carried")(function* (
  command: Pick<DraftItem, "conversationId" | "draftStatus" | "forkFollows">,
  existing: OrchestrationV2TurnItem | undefined,
  items: readonly OrchestrationV2TurnItem[],
  { threadId, store }: { readonly threadId: ThreadId; readonly store: Store },
) {
  const carried = draftTalk(command, existing, items);
  const { forkFollows } = command;
  if (existing || carried.forkTalk || !forkFollows || command.draftStatus !== "open")
    return carried;
  const { item } = yield* store.getRuntimeResponseContext(threadId, forkFollows);
  if (item?.type !== "user_input_request" || item.status !== "completed" || item.forkReopenedAs)
    return carried;
  const {
    awaiting: _awaiting,
    waitingSince: _since,
    ...talk
  } = item.forkTalk ?? {
    id: item.requestId,
    messages: [],
  };
  return {
    ...carried,
    forkTalk: {
      ...talk,
      // A draft counts its own versions, and all of this was said before the first.
      messages: talk.messages.map(({ pick: _pick, ...message }) => ({ ...message, revision: 1 })),
      news: "changed",
    },
  };
});

/** The user opened it, so it is no longer news. */
export const seenInboxTalk = Effect.fn("ForkInboxTalk.seen")(function* (
  threadId: ThreadId,
  requestId: RuntimeRequestId,
  store: Store,
) {
  const item = yield* findTalkItem(threadId, { requestId }, store);
  if (!item?.forkTalk?.news) return [];
  const { news: _news, ...forkTalk } = item.forkTalk;
  return [updatedTalkItem({ ...item, forkTalk }, yield* DateTime.now)];
});

/** The run that has a message now: the one it started or steered, or the last that took it over. */
export function talkRunOf(
  message: Pick<OrchestrationV2ConversationMessage, "id" | "runId">,
  runs: readonly OrchestrationV2Run[],
): OrchestrationV2Run | undefined {
  const first =
    runs.findLast((run) => run.userMessageId === message.id) ??
    runs.find((run) => run.id === message.runId);
  if (!first) return undefined;
  let current = first;
  for (let hops = 0; hops < runs.length; hops++) {
    const next = runs.findLast(
      (run) =>
        run.id !== current.id &&
        run.ordinal > current.ordinal &&
        (run.restartContinuationOfRunId === current.id ||
          run.manualContinuationOfRunId === current.id ||
          run.usageLimitContinuationOfRunId === current.id ||
          (forkBotOriginRun(run, runs).id === current.id &&
            forkBotOriginRun(run, runs).id !== run.id)),
    );
    if (!next) break;
    current = next;
  }
  return current;
}

const RECENT_RUNS = 100;
export const readTalkRun = Effect.fn("ForkInboxTalk.readRun")(function* <E>(
  threadId: ThreadId,
  message: Pick<OrchestrationV2ConversationMessage, "id" | "runId">,
  store: RecordReader<E>,
) {
  const recent = yield* store.getThreadRecords(threadId, ["runs"], { latestRunLimit: RECENT_RUNS });
  const run = talkRunOf(message, recent.runs);
  if (run || !message.runId) return run;
  const older = yield* store.getThreadRecords(threadId, ["runs"], { runIds: [message.runId] });
  return talkRunOf(message, older.runs);
});

/**
 * What a bot answered the user with before answers went on the item itself. It was kept beside the
 * item, where nothing shows it any more, so the text of an open item opens with it.
 */
export function withSavedAnswer(talk: ForkInboxTalk | undefined, text: string | undefined) {
  const asked = talk?.messages.findLastIndex(({ from }) => from === "user") ?? -1;
  const answers = (talk?.messages ?? [])
    .slice(asked + 1)
    .flatMap(({ from, text: said }) => (from === "bot" && said.trim() ? [said.trim()] : []));
  return answers.length ? [...answers, ...(text ? [text] : [])].join("\n\n") : undefined;
}

const withAnswerInText = (item: TalkItem): TalkItem | undefined => {
  const { forkTalk } = item;
  if (!forkTalk || !isOpen(item)) return undefined;
  const messages = forkTalk.messages.filter((message) => message === lastFromUser(forkTalk));
  const talk = { ...forkTalk, messages };
  if (item.type === "comma_draft") {
    const forkContext = withSavedAnswer(forkTalk, item.forkContext);
    return forkContext === undefined ? undefined : { ...item, forkContext, forkTalk: talk };
  }
  const [question, ...rest] = item.questions;
  const forkContext = withSavedAnswer(forkTalk, question?.forkContext);
  return question && forkContext !== undefined
    ? { ...item, questions: [{ ...question, forkContext }, ...rest], forkTalk: talk }
    : undefined;
};

/**
 * Brings an item back once the run that had its message is over. Reads everything from the server's own records, so calling it early or twice
 * does nothing.
 */
export const returnInboxTalk = Effect.fn("ForkInboxTalk.return")(function* (
  threadId: ThreadId,
  requestId: RuntimeRequestId,
  store: Store,
) {
  const item = yield* findTalkItem(threadId, { requestId }, store);
  if (!item?.forkTalk) return [];
  const now = yield* DateTime.now;
  const answered = withAnswerInText(item);
  if (answered) return [updatedTalkItem(answered, now)];
  const forkTalk = yield* returnedTalk(threadId, item.forkTalk, store, now);
  return forkTalk ? [updatedTalkItem({ ...item, forkTalk }, now)] : [];
});

/** An exchange once the run that had it is over, or undefined while nothing changes. */
export const returnedTalk = Effect.fn("ForkInboxTalk.returned")(function* (
  threadId: ThreadId,
  talk: ForkInboxTalk,
  store: Pick<Store, "getThreadRecords" | "getMessagesById">,
  now: DateTime.Utc,
): Effect.fn.Return<
  ForkInboxTalk | undefined,
  | Effect.Error<ReturnType<Store["getThreadRecords"]>>
  | Effect.Error<ReturnType<Store["getMessagesById"]>>
> {
  if (!talk.awaiting) return undefined;
  const message = (yield* store.getMessagesById(threadId, [talk.awaiting])).get(talk.awaiting);
  const run = message && (yield* readTalkRun(threadId, message, store));
  if (run && !isOver(run)) {
    if (talk.waitingSince || !talk.unfinished) return undefined;
    // T3 picked the work up again after a restart or a usage limit, so the bot has it after all.
    const { news: _news, unfinished: _unfinished, ...rest } = talk;
    return { ...rest, waitingSince: lastFromUser(talk)?.at ?? DateTime.formatIso(now) };
  }
  // A message the run never read goes out again with the next one.
  if (
    run &&
    (run.status === "completed" || run.status === "failed") &&
    (yield* isUnread(threadId, run, talk.awaiting, store))
  )
    return undefined;
  const { awaiting, waitingSince, unfinished, ...rest } = talk;
  // It ended its work without touching the item, which comes back as it was.
  if (run?.status === "completed")
    return waitingSince || unfinished ? { ...rest, news: "unfinished" } : rest;
  // It already changed, so an unfinished run takes nothing from the user.
  if (!waitingSince) return run?.status === "queued" || unfinished ? undefined : rest;
  // `awaiting` stays: a retry of the run can still deal with it.
  return { ...rest, awaiting, unfinished: true, news: "unfinished" };
});

export const isUnread = Effect.fn("ForkInboxTalk.isUnread")(function* <E>(
  threadId: ThreadId,
  run: OrchestrationV2Run,
  messageId: MessageId,
  store: RecordReader<E>,
) {
  if (run.userMessageId === messageId) return false;
  const { turnItems } = yield* store.getThreadRecords(threadId, ["turnItems"], {
    turnItemTypes: ["user_message"],
    turnItemStatuses: ["pending"],
    turnItemRunIds: [run.id],
    messageRoles: [],
  });
  return turnItems.some((item) => item.type === "user_message" && item.messageId === messageId);
});
