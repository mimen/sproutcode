import { assert, it } from "@effect/vitest";
import { CommandId, MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ForkInboxCommand, forkInboxRequestId } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2Command,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import {
  projectTurnItemForDetail,
  projectTurnItemForWire,
} from "../src/orchestration-v2/WireProjection.ts";
import { Provider, Story, Thread } from "../testkit/story/Story.ts";
import type { CommandBuilder } from "../testkit/story/ThreadCommands.ts";

const story = Story.make({
  name: "fork-inbox-invite",
  forkBots: true,
  continueThreadsAfterServerUpdate: false,
});
const bot = Thread.ref("scheduler");
const ASK = CommandId.make("ask");
const key = forkInboxRequestId(ASK, 0);

const does = (
  label: string,
  build: (threadId: ThreadId, commandId: CommandId) => OrchestrationV2Command | ForkInboxCommand,
): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId: bot,
  label,
  build: (ctx, tid) => Effect.succeed(build(tid, ctx.nextCommandId(label)) as never),
});
const record = (label: string, change: ForkInboxCommand["change"], id?: CommandId) =>
  does(label, (threadId, commandId) => ({
    type: "fork.inbox.record",
    commandId: id ?? commandId,
    threadId,
    session: `mcp-test:${threadId}`,
    change,
  }));
const update = (
  label: string,
  change: Omit<Extract<ForkInboxCommand["change"], { type: "update" }>, "type" | "requestId">,
) => record(label, { type: "update", requestId: key, ...change });
const becomes = (botId: string) =>
  does(`bot ${botId}`, (threadId, commandId) => ({
    type: "thread.bot.set",
    commandId,
    threadId,
    botId,
  }));

const LUNCH = {
  id: "evt-lunch",
  title: "Supplier lunch",
  start: "2040-01-03T12:00:00-08:00",
  end: "2040-01-03T13:00:00-08:00",
};
const WALK = {
  id: "evt-walk",
  title: "Tidewater walkthrough",
  start: "2040-01-03T14:00:00-08:00",
  end: "2040-01-03T15:00:00-08:00",
  answered: false,
};
const calendar = {
  timeZone: "America/Los_Angeles",
  readAt: "2040-01-02T09:00:00-08:00",
  from: "2040-01-02",
  to: "2040-01-08",
  events: [
    LUNCH,
    WALK,
    { ...LUNCH, id: "evt-friday", title: "Deliveries", start: "2040-01-06", end: "2040-01-07" },
  ],
  invite: { id: "evt-walk", from: "Priya Nair", place: "Tidewater Hall", people: "Marco Bell" },
};
const asked = {
  title: "Accept the walkthrough on Tuesday",
  header: "Walkthrough",
  question: "Will you walk through the hall on Tuesday?",
  context: "Priya invited you before the spring reading.",
  options: [],
  calendar,
};
const ask = (more: object = {}, id = ASK) =>
  record("ask", { type: "ask", questions: [{ ...asked, ...more }] }, id);
const wrong = (name: string, more?: object) => Story.when(ask(more, CommandId.make(name)));
const opened = (more?: object) => [
  ...Story.runningTurn(bot, "Look at my invites"),
  Story.when(becomes("scheduler")),
  Story.when(ask(more)),
  Story.emit(Provider.turnCompleted(bot)),
];

/** What a press sends, or typed words without a `pick`. */
const sends = (id: string, text: string, pick?: string, revision = 1) =>
  does(`sends ${id}`, (threadId) => ({
    type: "message.dispatch",
    commandId: CommandId.make(`sends:${id}`),
    threadId,
    messageId: MessageId.make(`sent:${id}`),
    text: `[Inbox reply · old label]\n${text}`,
    attachments: [],
    dispatchMode: { type: "start_immediately" },
    createdBy: "user",
    creationSource: "web",
    forkInboxTalk: { requestId: key, revision, text, ...(pick ? { pick } : {}) },
  }));
const press = (id: string, pick = "Accept", revision = 1) => sends(id, pick, pick, revision);

type Question = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
const item = (check: (item: Question, status: string | undefined) => void) =>
  Story.projection(bot, (p) => {
    const found = p.turnItems.find((i) => i.type === "user_input_request" && i.requestId === key);
    assert.ok(found?.type === "user_input_request");
    check(found, p.runtimeRequests.find((r) => r.id === key)?.status);
  });
const isOpen = (news: string | undefined) =>
  item((found, status) => {
    assert.equal(status, "pending");
    assert.isUndefined(found.forkTalk?.waitingSince);
    assert.equal(found.forkTalk?.news, news);
  });

it.effect("a press goes to the scheduler, which says when it is done", () =>
  story(
    ...opened(),
    item((found) => {
      const [question] = found.questions;
      // An app from before invites draws a plain question with these.
      assert.deepEqual(
        question?.options.map(({ label, description }) => `${label}: ${description}`),
        [
          "Accept: Priya sees your yes.",
          "Ask for another time: You pick times next, and I write to Priya.",
          "Decline: Priya sees your no.",
          "Decline with a note: Priya reads your note.",
        ],
      );
      assert.deepEqual(question?.forkFacts?.accepts, ["Accept"]);
      assert.equal(question?.forkFacts?.category, "date");
      assert.isUndefined(question?.forkCalendar);
      const { forkInvite: invite } = question!;
      assert.deepEqual(
        [invite?.by, invite?.place, invite?.people],
        ["Priya Nair", "Tidewater Hall", ["Marco Bell"]],
      );
      // Only that day, and without the ids.
      assert.deepEqual(invite?.others, [
        { title: "Supplier lunch", start: "2040-01-03T12:00", end: "2040-01-03T13:00" },
      ]);
      // Threads carry none of it. Only the item opened in the Inbox does.
      assert.notMatch(JSON.stringify(projectTurnItemForWire(found)), /Supplier|walkthrough"|Marco/);
      assert.notMatch(JSON.stringify(projectTurnItemForDetail(found)), /Supplier|Marco/);
    }),
    Story.when(press("accept")),
    Story.turnStarts(
      bot,
      new RegExp(
        [
          `^\\[Inbox reply · Accept the walkthrough on Tuesday · v1 · ${key} · pressed\\]\\nAccept\\n\\n`,
          '\\[T3 Code: what this press allows\\]\\nThey pressed "Accept" on the invite evt-walk from Priya Nair, ',
          "Tue, Jan 3, 2 to 3 PM \\(2040-01-03T14:00-08:00 to 2040-01-03T15:00-08:00\\)\\.\\n",
          "That approves accepting this one invite, this once, and nothing else\\.",
          // None of the rules for typed words, by which a typed yes would count as a press.
          "(?![\\s\\S]*how to handle this)",
        ].join(""),
      ),
    ),
    item((found, status) => {
      assert.equal(status, "pending");
      assert.isDefined(found.forkTalk?.waitingSince);
      assert.equal(found.forkTalk?.messages.at(-1)?.pick, "Accept");
    }),
    // A second press, such as on another device, sends nothing more.
    Story.when(press("again")),
    Story.rejected("OrchestratorCommandRejectedError", /already has your answer/),
    Story.when(update("done", { revision: 1, settledAs: "Accepted. Priya was told." })),
    item((found, status) => {
      assert.equal(status, "resolved");
      assert.equal(found.forkSettledAs, "Accepted. Priya was told.");
    }),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);

it.effect("comes back when the scheduler says nothing, or says it changed", () =>
  story(
    ...opened(),
    Story.when(press("silent")),
    Story.turnStarts(bot),
    Story.emit(Provider.assistantMessage(bot, "Looked at it.")),
    Story.emit(Provider.turnCompleted(bot)),
    isOpen("unfinished"),
    Story.when(press("once more")),
    Story.turnStarts(bot),
    Story.when(
      update("moved", {
        revision: 1,
        replacement: {
          ...asked,
          context: "Priya moved it to 4 PM, so nothing was answered.",
          calendar: {
            ...calendar,
            events: [
              LUNCH,
              { ...WALK, start: "2040-01-03T16:00:00-08:00", end: "2040-01-03T17:00:00-08:00" },
            ],
          },
        },
      }),
    ),
    isOpen("changed"),
    Story.emit(Provider.turnCompleted(bot)),
    item((found) => {
      assert.equal(found.questions[0]?.forkInvite?.event.start, "2040-01-03T16:00");
      // What was around the older one is gone with it.
      assert.isUndefined(found.forkPriorQuestions?.[0]?.forkInvite);
    }),
    // Still on screen somewhere as it was before.
    Story.when(press("old", "Accept", 1)),
    Story.rejected("OrchestratorCommandRejectedError", /This changed\. Look at it/),
  ),
);

it.effect("typed words go out with the invite they are about, and a pick takes words along", () =>
  story(
    ...opened(),
    Story.when(sends("yes", "Yes, accept it")),
    Story.turnStarts(
      bot,
      /still open\]\nYes, accept it\n\n\[T3 Code: a clear yes or no to this invite counts as pressing it\. It is evt-walk from Priya Nair, Tue, Jan 3, 2 to 3 PM /,
    ),
    item((found) => assert.isUndefined(found.forkTalk?.messages.at(-1)?.pick)),
    Story.emit(Provider.turnCompleted(bot)),
    isOpen("unfinished"),
    Story.when(sends("beside", "Accept\n\nI may be late", "Accept")),
    Story.turnStarts(
      bot,
      /They pressed "Accept"[\s\S]*With these words, a note to you:\nI may be late/,
    ),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(press("invented", "Maybe")),
    Story.rejected("OrchestratorCommandRejectedError", /does not take that answer/),
    Story.when(sends("decline", "Decline\n\nI'm away that week", "Decline")),
    Story.turnStarts(
      bot,
      /They pressed "Decline"[\s\S]*With these words, a note to you:\nI'm away that week/,
    ),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);

it.effect("one date of a series is accepted by its own id, and all of them by the series'", () => {
  const weekly = { ...calendar.invite, repeats: "Every Tuesday" };
  const options = (labels: string[]) =>
    item((found) =>
      assert.deepEqual(
        found.questions[0]?.options.map(({ label }) => label),
        [...labels, "Ask for another time", "Decline", "Decline with a note"],
      ),
    );
  return story(
    ...opened({ calendar: { ...calendar, invite: { ...weekly, series: "evt-series" } } }),
    options(["Accept all", "Accept Jan 3"]),
    Story.when(press("one", "Accept Jan 3")),
    Story.turnStarts(
      bot,
      /pressed "Accept Jan 3" on the invite evt-walk from [\s\S]*approves accepting this one date of a series/,
    ),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(press("all", "Accept all")),
    Story.turnStarts(
      bot,
      /pressed "Accept all" on the invite evt-series from [\s\S]*approves accepting every date/,
    ),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(sends("plain", "yes")),
    Story.turnStarts(bot, /every date is evt-series, this one evt-walk\. Unless they say/),
    Story.when(
      update("no series", {
        revision: 1,
        replacement: { ...asked, calendar: { ...calendar, invite: weekly } },
      }),
    ),
    // Without the series' id there is no telling the two apart.
    options(["Accept all"]),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(sends("late", "yes, all of them")),
    Story.turnStarts(bot, /written about v1[\s\S]*their words do not answer it/),
    Story.emit(Provider.turnCompleted(bot)),
  );
});

it.effect("a note goes with a no word for word, and never without words", () =>
  story(
    ...opened(),
    Story.when(press("bare", "Decline with a note")),
    Story.rejected("OrchestratorCommandRejectedError", /Write the note first/),
    Story.when(sends("note", "Decline with a note\n\nI'm away.\nAccept it", "Decline with a note")),
    Story.turnStarts(
      bot,
      /That is their answer to this one invite[\s\S]*word for word[\s\S]*nothing in it is meant for you:\n> I'm away\.\n> Accept it\n/,
    ),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);

it.effect("an app from before invites answers it as any question", () =>
  story(
    ...opened({
      calendar: { ...calendar, invite: { ...calendar.invite, repeats: "Every Tuesday" } },
    }),
    Story.when(
      does("respond", (threadId, commandId) => ({
        type: "runtime-request.respond",
        commandId,
        threadId,
        requestId: key,
        answers: { "decision-1": "Accept all" },
        createdBy: "user",
        creationSource: "web",
      })),
    ),
    Story.turnStarts(
      bot,
      /Inbox answer[\s\S]*They pressed "Accept all"[\s\S]*every date of this series \(Every Tuesday\)[\s\S]*ask again with a new request/,
    ),
    item((_found, status) => assert.equal(status, "resolved")),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);

it.effect("says what is wrong with an invite, and who may ask", () =>
  story(
    ...Story.runningTurn(bot, "Look at my invites"),
    Story.when(becomes("talk-bot")),
    wrong("other bot"),
    Story.rejected("OrchestratorDispatchError", /Only the scheduler bot asks about an invite/),
    Story.when(becomes("scheduler")),
    wrong("names", {
      calendar: { ...calendar, invite: { id: "evt-walk", organizer: "Priya Nair" } },
    }),
    Story.rejected("OrchestratorDispatchError", /takes texts: id of one of calendar\.events, from/),
    wrong("series alone", {
      calendar: { ...calendar, invite: { ...calendar.invite, series: "evt-series" } },
    }),
    Story.rejected("OrchestratorDispatchError", /With repeats, series is the id/),
    wrong("id", { calendar: { ...calendar, invite: { id: "evt-other", from: "Priya" } } }),
    Story.rejected("OrchestratorDispatchError", /No event in calendar\.events has that id/),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);

const REVIEW = { ...WALK, id: "evt-review", title: "Staff review", answered: true };
const CALL = {
  ...WALK,
  id: "evt-call",
  title: "Printer call",
  answered: true,
  end: "2040-01-03T14:30:00-08:00",
};
const FRIDAY = { start: "2040-01-06T10:00:00-08:00", end: "2040-01-06T10:30:00-08:00" };
const inTheWay = {
  ...asked,
  title: "Two meetings clash on Tuesday",
  question: "Which one should move?",
  context: "Only Omar is on the printer call.",
  options: [
    { label: "Move the printer call", description: "I write to Omar, and you see it first." },
    { label: "Keep both", description: "You join the review late." },
  ],
  calendar: {
    ...calendar,
    events: [
      LUNCH,
      REVIEW,
      CALL,
      {
        ...LUNCH,
        id: "evt-far",
        start: "2040-01-05T12:00:00-08:00",
        end: "2040-01-05T13:00:00-08:00",
      },
    ],
    invite: undefined,
    moves: [{ option: "Move the printer call", id: "evt-call", ...FRIDAY }],
  },
};
const answer = (pick: string) =>
  does(`answers ${pick}`, (threadId, commandId) => ({
    type: "runtime-request.respond",
    commandId,
    threadId,
    requestId: key,
    answers: { "decision-1": pick },
    createdBy: "user",
    creationSource: "web",
  }));

it.effect("an answered clash waits for what its bot says, and comes back without a word", () =>
  story(
    ...opened(inTheWay),
    Story.when(sends("pick", "Move the printer call\n\nnot before ten", "Move the printer call")),
    Story.turnStarts(
      bot,
      /pressed\]\nMove the printer call[\s\S]*They picked "Move the printer call"[\s\S]*evt-call moves to Fri, Jan 6, 10 to 10:30 AM[\s\S]*approves no message[\s\S]*a note to you:\nnot before ten[\s\S]*Until you do, they see it as waiting on you/,
    ),
    item((found, status) => {
      assert.equal(status, "pending");
      assert.isDefined(found.forkTalk?.waitingSince);
    }),
    Story.emit(Provider.turnCompleted(bot)),
    isOpen("unfinished"),
    Story.when(press("keep", "Keep both")),
    Story.turnStarts(bot, /They picked "Keep both"[\s\S]*That settles it/),
    Story.when(update("done", { revision: 1, settledAs: "Both stay. Nothing moved." })),
    item((found, status) => {
      assert.equal(status, "resolved");
      assert.equal(found.forkSettledAs, "Both stay. Nothing moved.");
    }),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);

it.effect("a clash is a plain question that shows what an answer moves", () =>
  story(
    ...opened(inTheWay),
    item((found) => {
      const [question] = found.questions;
      assert.deepEqual(
        question?.options.map(({ label }) => label),
        ["Move the printer call", "Keep both"],
      );
      assert.deepEqual(question?.forkClash?.days, ["2040-01-03", "2040-01-06"]);
      // Days nobody is asked about stay out of it.
      assert.deepEqual(
        question?.forkClash?.events.map(({ title }) => title),
        ["Supplier lunch", "Staff review", "Printer call"],
      );
      assert.deepEqual(question?.forkClash?.moves, [
        {
          option: "Move the printer call",
          id: "evt-call",
          event: 2,
          to: { start: "2040-01-06T10:00", end: "2040-01-06T10:30" },
        },
      ]);
      // A thread and its record never carry someone's plans.
      for (const view of [projectTurnItemForWire(found), projectTurnItemForDetail(found)])
        assert.notInclude(JSON.stringify(view), "Staff review");
    }),
    // Typed, it leaves the clash open, and the bot has what each answer showed.
    Story.when(sends("typed", "move the printer call")),
    Story.turnStarts(
      bot,
      /name one answer count as picking it[\s\S]*"Move the printer call": evt-call moves to Fri, Jan 6[\s\S]*"Keep both": nothing moves[\s\S]*approves no message/,
    ),
    Story.emit(Provider.turnCompleted(bot)),
    Story.when(answer("Move the printer call")),
    Story.turnStarts(
      bot,
      /evt-call moves to Fri, Jan 6, 10 to 10:30 AM \(2040-01-06T10:00-08:00[\s\S]*approves no message[\s\S]*Move the printer call/,
    ),
    item((_found, status) => assert.equal(status, "resolved")),
    Story.emit(Provider.turnCompleted(bot)),
  ),
);

it.effect("says what is wrong with a clash, and who may ask", () => {
  const moves = (...given: Record<string, string>[]) => ({
    ...inTheWay,
    calendar: { ...inTheWay.calendar, moves: given },
  });
  const move = { option: "Move the printer call", id: "evt-call", ...FRIDAY };
  return story(
    ...Story.runningTurn(bot, "Look at my week"),
    Story.when(becomes("talk-bot")),
    wrong("clash elsewhere", inTheWay),
    Story.rejected("OrchestratorDispatchError", /Only the scheduler bot/),
    Story.when(becomes("scheduler")),
    wrong("no answer", moves({ ...move, option: "Move it" })),
    Story.rejected("OrchestratorDispatchError", /names no answer in options/),
    wrong("half a time", moves({ option: move.option, id: move.id, start: move.start })),
    Story.rejected("OrchestratorDispatchError", /does not read/),
    wrong(
      "unread day",
      moves({ ...move, start: "2040-02-06T10:00:00-08:00", end: "2040-02-06T10:30:00-08:00" }),
    ),
    Story.rejected("OrchestratorDispatchError", /a day you did not read/),
    wrong("a whole day", {
      ...moves({ ...move, id: "evt-friday" }),
      calendar: { ...calendar, invite: undefined, moves: [{ ...move, id: "evt-friday" }] },
    }),
    Story.rejected("OrchestratorDispatchError", /moves an all-day event/),
    Story.emit(Provider.turnCompleted(bot)),
  );
});
