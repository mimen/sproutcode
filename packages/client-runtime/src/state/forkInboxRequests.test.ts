import { scopedThreadKey } from "../environment/index.ts";
import {
  EnvironmentId,
  NodeId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it, describe, onTestFinished, vi } from "vite-plus/test";

import type { ForkInboxBriefingEntry } from "./forkInboxBriefings.ts";
import { type ForkInboxEntry, forkInboxVersionId } from "./forkInboxList.ts";
import {
  forkInboxBriefingOpen,
  forkInboxBriefingRequests,
  forkInboxBriefingStage,
  forkInboxUndoesIn,
  nextForkReportRequest,
} from "./forkInboxRequests.ts";
import { createForkInboxSession } from "./forkInboxSession.ts";
import { v2Now, v2Projection } from "./orchestrationV2TestFixtures.ts";
import {
  derivePendingThreadRequests,
  type ThreadPendingUserInput,
  forkInboxSelection,
  resolveQuestionCursor,
  NO_QUESTION_REPLY,
  createForkQuestionReplies,
  questionReply,
  type QuestionReply,
  questionReplyConflict,
  questionReplyPosition,
} from "./threadRequests.ts";

const AT = "2027-01-01T12:00:00.000Z";
const where = { environmentId: EnvironmentId.make("mini"), threadId: ThreadId.make("models") };
const briefing: ForkInboxBriefingEntry = {
  ...where,
  botId: "models",
  id: "mon",
  report: "AI plan usage",
  takeaway: "One plan has slack.",
  attachmentId: "mon-html",
  height: 900,
  at: AT,
  requests: ["GOOG-1", "fork:inbox:spare:0"],
};
const google: ForkInboxEntry = {
  ...where,
  botId: "models",
  key: "fork:inbox:item:google-1",
  itemId: "GOOG-1",
  reported: true,
  type: "question",
  title: "Decide on Google's cheaper plan",
  category: "decision",
  createdAt: AT,
};
const { itemId: _itemId, reported: _reported, ...asked } = google;
const spare: ForkInboxEntry = {
  ...asked,
  key: "fork:inbox:spare:0",
  version: "1",
  title: "Give Gemini the spare work",
};

const read = (
  { key, itemId, version, title }: ForkInboxEntry,
  status: "waiting" | "completed" = "waiting",
) =>
  AsyncResult.success<ForkInboxItemResult>({
    title,
    responseCapability: "message",
    item: {
      id: TurnItemId.make(`item:${key}`),
      threadId: where.threadId,
      runId: null,
      nodeId: NodeId.make(`node:${key}`),
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: 1,
      status,
      title: null,
      startedAt: DateTime.makeUnsafe(AT),
      completedAt: null,
      updatedAt: DateTime.makeUnsafe(AT),
      type: "user_input_request",
      requestId: RuntimeRequestId.make(key),
      questions: [
        {
          id: "decision-1",
          header: "Plan",
          question: "Move it?",
          options: [],
          forkRevision: Number(version ?? 1),
          ...(itemId ? { forkReportItemId: itemId } : {}),
        },
      ],
      responseMode: "message",
    },
  });

it("counts a report's questions as the Inbox does, and closes one here before the server knows", () => {
  const registry = AtomRegistry.make();
  const session = createForkInboxSession({ registry, windowMs: 60_000 });
  const state = () => registry.get(session.stateAtom);
  const submit = (entry: ForkInboxEntry, answer: string) =>
    session.submit({
      kind: "answer",
      label: entry.title,
      closes: [forkInboxVersionId(entry)],
      submitted: { kind: "answer", about: entry, answers: { "decision-1": answer }, at: AT },
      dispatch: async () => ({ type: "sent" }),
    });
  const details = [read(google), read(spare)];
  const shown = (entries: readonly ForkInboxEntry[], reads = details) =>
    forkInboxBriefingRequests(briefing, entries, reads, state()).map((request) =>
      request.state === "closed"
        ? [request.item.questionAnswer?.answers["decision-1"], request.undo]
        : request.state === "open"
          ? [request.entry.title, request.current]
          : request.state,
    );

  const elsewhere = { ...google, threadId: ThreadId.make("other") };
  expect(forkInboxBriefingOpen(briefing, [google, elsewhere, spare])).toBe(2);
  expect(shown([google, spare])).toEqual([
    [google.title, true],
    [spare.title, true],
  ]);

  // A report names a question by what its bot calls it, or by its key.
  const idOf = (entry: ForkInboxEntry) => entry.itemId ?? entry.key;
  const next = (entries: readonly ForkInboxEntry[], after: ForkInboxEntry, takes = true) =>
    nextForkReportRequest(
      forkInboxBriefingRequests(briefing, entries, details, state()),
      idOf(after),
      () => takes,
    );
  // Down the report, and around its end. Never itself.
  expect(next([google, spare], google)).toBe(idOf(spare));
  expect(next([google, spare], spare)).toBe(idOf(google));
  expect(next([google, spare], google, false)).toBeNull();

  submit(google, "Keep");
  expect(next([spare], spare)).toBeNull();
  expect(shown([spare])).toEqual([
    ["Keep", true],
    [spare.title, true],
  ]);
  expect(forkInboxUndoesIn(briefing, state())).toBe(true);
  expect(forkInboxUndoesIn({ ...briefing, requests: ["fork:inbox:spare:0"] }, state())).toBe(false);
  // Both can still be taken back, one after the other.
  submit(spare, "Yes");
  expect(shown([])).toEqual([
    ["Keep", false],
    ["Yes", true],
  ]);
  session.undoLatest();
  expect(shown([spare])).toEqual([
    ["Keep", true],
    [spare.title, true],
  ]);

  // The bot reworded the one that was answered. The new wording was not.
  const reworded = { ...google, key: "fork:inbox:item:google-2" };
  expect(shown([reworded, spare], [read(reworded), read(spare)])[0]).toEqual([google.title, true]);
  // The list is ahead of the content, which must not be answered as if it were the new version.
  expect(shown([reworded, spare])[0]).toEqual([google.title, false]);
  // Closed on the server, whatever the list still says.
  expect(shown([google, spare], [read(google, "completed"), read(spare)])[0]).toEqual([
    undefined,
    false,
  ]);
  session.undoLatest();
});

it("keeps a question its bot has in the report, and says when to read it again", () => {
  const session = { submitted: new Map(), pending: [] };
  const stage = (talk?: ForkInboxEntry["talk"]) => {
    const requests = forkInboxBriefingRequests(
      briefing,
      [talk ? { ...google, talk } : google, spare],
      [read(google), read(spare)],
      session,
    );
    expect(requests.map(({ state }) => state)).toEqual(["open", "open"]);
    return forkInboxBriefingStage(requests);
  };
  expect(stage()).toEqual({ key: "", waits: false });
  // The list hears of it before the question is read again.
  const waiting = stage({ id: "t", waitingSince: AT });
  const back = stage({ id: "t", news: "replied" });
  expect(waiting.waits).toBe(true);
  expect(back.waits).toBe(false);
  expect(back.key).not.toBe(waiting.key);
});

const requestId = RuntimeRequestId.make("async-question");
const nodeId = NodeId.make("async-question-node");

const questionProjection: OrchestrationV2ThreadProjection = {
  ...v2Projection,
  runtimeRequests: [
    {
      id: requestId,
      nodeId,
      providerTurnId: null,
      nativeRequestRef: null,
      kind: "user_input",
      status: "pending",
      responseCapability: { type: "message" },
      createdAt: v2Now,
      resolvedAt: null,
    },
  ],
  turnItems: [
    {
      id: TurnItemId.make("async-question-item"),
      threadId: v2Projection.thread.id,
      runId: null,
      nodeId,
      providerThreadId: null,
      providerTurnId: null,
      nativeItemRef: null,
      parentItemId: null,
      ordinal: 0,
      status: "completed",
      title: null,
      startedAt: v2Now,
      completedAt: v2Now,
      updatedAt: v2Now,
      type: "user_input_request",
      requestId,
      responseMode: "message",
      questions: [
        {
          id: "next",
          header: "Next",
          question: "What should happen next?",
          required: true,
          allowCustomAnswer: false,
          options: [{ label: "Continue", value: "  continue  ", description: "Resume work" }],
        },
      ],
    },
  ],
};

describe("pending v2 questions", () => {
  it("leaves chat available until a decision is selected and prioritizes a live callback", () => {
    const first = derivePendingThreadRequests(questionProjection).userInputs[0]!;
    const second = { ...first, requestId: RuntimeRequestId.make("second") };
    const requests = [first, second];
    const bundle = {
      ...first,
      questions: [...first.questions, { ...first.questions[0]!, id: "follow-up" }],
    };
    expect(forkInboxSelection([bundle, second], second.requestId)).toEqual({
      choices: [],
      active: [bundle],
    });
    expect(forkInboxSelection(requests, null)).toEqual({ choices: requests, active: [] });
    expect(forkInboxSelection(requests, second.requestId).active).toEqual([second]);
    expect(forkInboxSelection([first], second.requestId).active).toEqual([]);
    const live = {
      requestId,
      questions: first.questions,
      createdAt: first.createdAt,
      dismissible: false,
      responseCapability: "live" as const,
    };
    expect(forkInboxSelection([live, second], second.requestId)).toEqual({
      choices: [],
      active: [live],
    });
  });

  describe("question replies", () => {
    const ask = (id: string, version = 1, extra = {}): ThreadPendingUserInput => ({
      requestId: RuntimeRequestId.make(id),
      createdAt: "2026-07-13T00:00:00.000Z",
      questions: [
        {
          id: `decision-${version}`,
          header: id,
          question: id,
          options: [],
          multiSelect: false,
          ...extra,
        },
      ],
      responseMode: "message",
      responseCapability: "message",
      dismissible: true,
    });
    const empty = { reply: false, message: false };
    const typed = { reply: true, message: false };
    const see = (
      state: QuestionReply,
      pending: readonly ThreadPendingUserInput[],
      holds = empty,
      rest: {
        awake?: readonly ThreadPendingUserInput[];
        sending?: string;
        done?: string;
        form?: boolean;
      } = {},
    ) =>
      questionReply(state, {
        type: "questions",
        pending,
        awake: rest.awake ?? pending,
        holds,
        composerTaken: rest.form ?? false,
        sending: new Set(rest.sending ? [RuntimeRequestId.make(rest.sending)] : []),
        done: new Set(rest.done ? [RuntimeRequestId.make(rest.done)] : []),
      });
    const a = ask("a");
    const b = ask("b");
    const c = ask("c");

    it("attaches a new question once, and never over an ordinary message", () => {
      const first = see(NO_QUESTION_REPLY, [a]);
      expect(first.attached).toBe(a);
      const cleared = questionReply(first, { type: "clear", pending: [a], awake: [a] });
      expect(cleared.attached).toBeNull();
      expect(see(cleared, [a]).attached).toBeNull();
      expect(see(cleared, [a, b]).attached).toBe(b);

      const typing = see(NO_QUESTION_REPLY, [a], { reply: false, message: true });
      expect(typing.attached).toBeNull();
      // Deleting or sending the message must not hand the next words to the question.
      expect(see(typing, [a]).attached).toBeNull();
      expect(questionReply(typing, { type: "attach", question: a, holds: empty }).attached).toBe(a);
    });

    it("goes on to the next question once one is answered, though its words are still kept", () => {
      const state = see(NO_QUESTION_REPLY, [a, b]);
      const next = see(state, [a, b], typed, { awake: [b], done: "a" });
      expect(next.attached).toBe(b);
      // An undo opens it again, unless the next reply was started by then.
      expect(questionReply(next, { type: "attach", question: a, holds: empty }).attached).toBe(a);
      expect(questionReply(next, { type: "attach", question: a, holds: typed }).attached).toBe(b);
    });

    it("keeps a held reply on the version it was started on", () => {
      const state = see(NO_QUESTION_REPLY, [a, b]);
      const revised = ask("a", 2);
      const held = see(state, [revised, b], typed);
      expect(held.attached).toBe(a);
      expect(questionReplyConflict(held, [revised, b])).toBe("revised");
      expect(questionReply(held, { type: "attach", question: b, holds: typed }).attached).toBe(a);
      expect(
        questionReply(held, { type: "attach", question: revised, holds: empty }).attached,
      ).toBe(revised);

      const closed = see(state, [b], typed);
      expect(closed.attached).toBe(a);
      expect(questionReplyConflict(closed, [b])).toBe("closed");
      expect(see(closed, [b], typed, { form: true }).attached).toBe(a);
      expect(see(closed, [b]).attached).toBe(b);

      expect(see(state, [revised, b]).attached).toBe(revised);
      expect(see(state, [b], empty, { sending: "a" }).attached).toBe(a);
      expect(see(state, [a, b], empty, { awake: [b] }).attached).toBe(b);
      expect(see(state, [a, b], empty, { form: true }).attached).toBeNull();
    });

    it("moves past held text without moving the reply", () => {
      const signIn = ask("sign-in", 1, { forkSignInInstanceId: "codex" });
      const pending = [a, signIn, b, c];
      const step = (state: QuestionReply, by: 1 | -1, holds = empty) =>
        questionReply(state, { type: "step", by, pending, awake: pending, holds });
      const start = see(NO_QUESTION_REPLY, pending);
      expect(step(start, 1).attached).toBe(b);
      expect(step(start, -1).attached).toBe(c);
      const looking = step(step(start, 1, typed), 1, typed);
      expect(looking.attached).toBe(a);
      expect(questionReplyPosition(looking, pending)).toEqual({ index: 2, total: 3 });
      expect(step(looking, 1).attached).toBe(a);
    });

    it("keeps a reply its question closed on, and drops one the server took", async () => {
      const ref = {
        environmentId: EnvironmentId.make("environment"),
        threadId: ThreadId.make("thread"),
      };
      const written = new Set<string>();
      const saved: string[] = [];
      const registry = AtomRegistry.make();
      const make = (stored: string | null, store = AtomRegistry.make()) =>
        createForkQuestionReplies(store, {
          holdsReply: (_ref, { requestId }) => written.has(requestId),
          holdsMessage: () => false,
          heldReplies: () => [],
          discard: (_ref, requestId) => void written.delete(requestId),
          nowMs: () => 0,
          load: () => Promise.resolve(stored),
          save: (passed) => void saved.push(passed),
        });
      const replies = make(null, registry);
      const sync = (store: typeof replies, pending: readonly ThreadPendingUserInput[]) =>
        store.sync(ref, {
          pending,
          awake: pending,
          composerTaken: false,
          sending: new Set(),
          done: new Set(),
        });

      sync(replies, [a, b]);
      written.add(a.requestId);
      const elsewhere = replies.keepUnsent({
        ...ref,
        pendingRequestIds: [b.requestId],
        unansweredRequestIds: [a.requestId],
      });
      expect(elsewhere.unansweredRequestIds).toEqual([]);
      expect(elsewhere.pendingRequestIds).toContain(a.requestId);
      sync(replies, [b]);
      expect(replies.read(ref).attached).toBe(a);

      // This device's own answer won after all.
      replies.settleSent(ref, a.requestId);
      expect(written.size).toBe(0);
      expect(replies.keptRequests(ref)).toEqual([]);
      sync(replies, [b]);
      expect(replies.read(ref).attached).toBe(b);

      replies.settleSent(ref, b.requestId);
      written.add(b.requestId);
      const accepted = { ...ref, pendingRequestIds: [], unansweredRequestIds: [b.requestId] };
      expect(replies.keepUnsent(accepted).unansweredRequestIds).toEqual([b.requestId]);
      // A second pruner asks after the first has forgotten that the answer was sent.
      expect(replies.keepUnsent(accepted).unansweredRequestIds).toEqual([b.requestId]);

      written.clear();
      replies.clear(ref, { pending: [a], awake: [a] });
      const restarted = make(saved.at(-1)!);
      await restarted.load();
      sync(restarted, [a]);
      expect(restarted.read(ref).attached).toBeNull();

      // A form that would take the composer waits for the last key, not the first.
      vi.useFakeTimers();
      onTestFinished(() => void vi.useRealTimers());
      const isTyping = () => registry.get(replies.typingAtom(scopedThreadKey(ref)));
      replies.noteTyping(ref, true);
      vi.advanceTimersByTime(1_000);
      replies.noteMessageTyping(ref, true);
      vi.advanceTimersByTime(1_000);
      expect(isTyping()).toBe(true);
      vi.advanceTimersByTime(1_000);
      expect(isTyping()).toBe(false);
    });
  });

  it("keeps the preview on the same question and continues review when it closes", () => {
    const a = { requestId: RuntimeRequestId.make("a") };
    const b = { requestId: RuntimeRequestId.make("b") };
    const c = { requestId: RuntimeRequestId.make("c") };
    const cursor = { id: b.requestId, index: 1, reviewing: true };
    expect(resolveQuestionCursor([b, c], cursor)).toEqual({ ...cursor, index: 0 });
    expect(resolveQuestionCursor([a, c], cursor)).toEqual({ ...cursor, id: c.requestId });
    expect(resolveQuestionCursor([a], cursor)).toEqual({
      id: a.requestId,
      index: 0,
      reviewing: true,
    });
    const closed = resolveQuestionCursor([], cursor);
    expect(resolveQuestionCursor([c], closed)).toEqual({
      id: c.requestId,
      index: 0,
      reviewing: false,
    });
  });

  it("lists questions in the order they were asked", () => {
    const request = questionProjection.runtimeRequests[0]!;
    const item = questionProjection.turnItems.find((entry) => entry.type === "user_input_request")!;
    const ids = ["third", "first", "second"].map((id) => RuntimeRequestId.make(id));
    const ordinals = [3, 1, 2];
    const listed = derivePendingThreadRequests({
      runtimeRequests: ids.map((id) => ({ ...request, id })),
      turnItems: ids.map((id, index) => ({
        ...item,
        requestId: id,
        ordinal: ordinals[index]!,
      })) as typeof questionProjection.turnItems,
    });
    expect(listed.userInputs.map((entry) => entry.requestId)).toEqual(["first", "second", "third"]);
  });
});
