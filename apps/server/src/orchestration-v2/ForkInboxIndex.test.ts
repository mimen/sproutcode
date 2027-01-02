import { assert, it } from "@effect/vitest";
import type { ForkBotItem, ForkBotReport } from "@t3tools/contracts/forkBots";
import type { ForkBriefing } from "@t3tools/contracts/forkBriefings";
import { type ForkInboxAct, forkInboxItemRequestId } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import { moveForkItems } from "../forkItems/moveForkItems.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { makeForkBotQueue } from "./ForkBotQueue.ts";
import { findForkBriefingRender } from "./ForkBriefings.ts";
import { makeForkInboxIndex } from "./ForkInboxIndex.ts";
import { returnInboxTalk } from "./ForkInboxTalk.ts";
import * as ForkInboxTalkReactor from "./ForkInboxTalkReactor.ts";
import * as Orchestrator from "./Orchestrator.ts";

const AT = "2026-12-03T10:00:00.000Z";
const item = (id: string, more: Partial<ForkBotItem> = {}): ForkBotItem => ({
  id,
  kind: "decide",
  summary: `Accept ${id}`,
  question: `Accept ${id}?`,
  context: "It arrived **today**.",
  options: [
    { label: "Accept", description: "Reply yes" },
    { label: "Hold", description: "Ask again" },
  ],
  ...more,
});

const briefing = (id: string, report: string, at: string, doneAt?: string): ForkBriefing => ({
  id,
  report,
  takeaway: "One sentence.",
  attachmentId: `${id}-html`,
  height: 900,
  at,
  ...(doneAt ? { doneAt } : {}),
});

it.layer(SqlitePersistence.layerMemory)("ForkInboxIndex", (it) => {
  it.effect("lists what bots and threads ask now, and opens the exact version listed", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const thread = (id: string, state: object, report?: Partial<ForkBotReport>) =>
        sql`
          INSERT INTO orchestration_v2_projection_threads (
            thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
            created_at, updated_at, archived_at, deleted_at, payload_json
          ) VALUES (${id}, 'project-1', ${id}, 'codex', 'full-access', 'default', ${AT}, ${AT}, NULL,
            NULL, ${JSON.stringify({
              ...state,
              botReport: report && { asks: 0, status: "", due: false, reportedAt: AT, ...report },
            })})`;
      const request = (
        threadId: string,
        id: string,
        question: Partial<OrchestrationV2UserInputQuestion>,
        closed?: object,
      ) =>
        Effect.all([
          sql`INSERT INTO orchestration_v2_projection_runtime_requests (
              runtime_request_id, thread_id, node_id, kind, status, created_at, payload_json
            ) VALUES (${id}, ${threadId}, ${`node:${id}`}, 'user_input',
              ${closed ? "resolved" : "pending"}, ${AT},
              ${JSON.stringify({ responseCapability: { type: "message" } })})`,
          sql`INSERT INTO orchestration_v2_projection_turn_items (
              turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json
            ) VALUES (${`item:${id}`}, ${threadId}, ${`node:${id}`}, 1, 'user_input_request',
              ${closed ? "completed" : "waiting"}, ${AT}, ${JSON.stringify({
                id: `item:${id}`,
                threadId,
                runId: null,
                nodeId: `node:${id}`,
                providerThreadId: null,
                providerTurnId: null,
                nativeItemRef: null,
                parentItemId: null,
                ordinal: 1,
                status: "waiting",
                title: null,
                startedAt: AT,
                completedAt: null,
                updatedAt: AT,
                ...closed,
                type: "user_input_request",
                requestId: id,
                questions: [
                  {
                    id: "decision-1",
                    header: "Tent",
                    question: "Accept the tent quote?",
                    options: [],
                    forkRevision: 1,
                    ...question,
                  },
                ],
              })})`,
        ]);
      yield* thread(
        "talent",
        { botId: "talent" },
        {
          items: [
            item("held", { quiet: true, title: "Price the pass", waiting: { who: "Mimi" } }),
            item("asked"),
          ],
          updates: [{ id: "u1", text: "Ana booked Friday", at: AT }],
          briefings: [
            {
              ...briefing("fees-nov", "Fees", "2026-11-01T10:00:00.000Z"),
              requests: ["paid", "dropped"],
            },
            {
              ...briefing("holds", "Holds", "2026-11-02T10:00:00.000Z", AT),
              requests: ["asked", "held"],
            },
            {
              ...briefing("fees-dec", "Fees", "2026-12-01T10:00:00.000Z"),
              requests: ["held", "fork:inbox:direct:0"],
            },
          ],
          withdrawnItems: [{ item: item("dropped"), at: AT }],
        },
      );
      yield* thread(
        "talent-helper",
        { botId: "talent", settledOverride: "settled" },
        { items: [item("stale")] },
      );
      yield* thread(
        "mine",
        { botId: null },
        { items: [item("copy")], briefings: [briefing("copy", "Copy", AT, AT)] },
      );
      yield* thread("started", { settledOverride: "settled" });
      yield* request("talent", "fork:inbox:tent:0", {
        forkReportItemId: "asked",
        forkContext: "Long private context.",
        forkReportDue: "2026-12-05",
        forkThreadId: ThreadId.make("started"),
      });
      yield* request("mine", "fork:inbox:mine:0", { forkFacts: { title: "Merge the fix" } });
      yield* request("mine", "fork:inbox:mine:pay", {
        forkFacts: {
          title: "Pay Juniper",
          payment: {
            payee: "Juniper Paper Co.",
            amount: "462.50",
            currency: "USD",
            for: "Cotton rag",
            method: "PayPal",
            to: "orders@juniper.example",
            payeeDetails: "changed",
            payeeNote: "A new address came by email.",
          },
          media: [
            { type: "file", attachmentId: "small", mimeType: "image/png", bytes: 400_000 },
            { type: "file", attachmentId: "second", mimeType: "image/png", bytes: 9_000_000 },
          ],
        },
        forkCalendar: {
          minutes: 45,
          timeZone: "UTC",
          readAt: AT as never,
          from: "2026-12-04",
          to: "2026-12-05",
          events: [{ title: "Dentist", start: "2026-12-04T10:00", end: "2026-12-04T11:00" }],
          offers: [
            { start: "2026-12-04T09:00", end: "2026-12-04T10:00", gone: true },
            { start: "2026-12-05T09:30", end: "2026-12-05T10:15" },
          ],
        },
      });
      yield* request("mine", "fork:inbox:mine:invite", {
        forkFacts: { title: "Answer the invite", category: "date" },
        forkInvite: {
          id: "walk",
          by: "Gia Moss",
          timeZone: "UTC",
          readAt: AT as never,
          event: { title: "Walkthrough", start: "2026-12-06T14:00", end: "2026-12-06T14:45" },
          from: "2026-12-06",
          to: "2026-12-06",
          others: [{ title: "Dentist", start: "2026-12-06T10:00", end: "2026-12-06T11:00" }],
        },
      });
      // A picker holds up its thread, and stays there.
      yield* request("mine", "picker", { forkRevision: undefined });
      yield* request(
        "mine",
        "fork:inbox:mine:1",
        { forkFacts: { title: "Rerun it" } },
        { status: "completed", completedAt: AT },
      );
      yield* thread("done", { settledOverride: "settled" });
      yield* request("done", "fork:inbox:done:0", {});
      const link = (key: string) => ({ threadId: ThreadId.make("talent"), key });
      yield* thread(
        "chief",
        { botId: "chief" },
        {
          today: {
            day: "1970-01-01",
            timeZone: "UTC",
            at: "1970-01-01T00:00:00.000Z",
            headline: "Book the show",
            lines: [
              {
                id: "decide",
                title: "Set the price",
                why: "Doors open soon",
                section: "focus",
                links: [link("held"), link("paid"), link("unknown")],
              },
            ],
          },
        },
      );
      const over = { status: "completed", completedAt: AT };
      yield* request("talent", "fork:inbox:item:paid", { forkReportItemId: "paid" }, over);
      yield* request("talent", "fork:inbox:direct:0", { forkFacts: { title: "Rent it" } }, over);

      yield* sql`DELETE FROM fork_item_moves WHERE name = 'updates'`;
      yield* moveForkItems(sql);
      const index = yield* makeForkInboxIndex;
      const list = yield* index.list();
      assert.deepStrictEqual(list.today?.closed, [link("paid")]);
      const own = list.rows.filter(({ threadId }) => threadId === "mine");
      assert.deepStrictEqual(
        own.map(({ title, botId }) => [title, botId]),
        [
          ["Merge the fix", "thread:mine"],
          ["Answer the invite", "thread:mine"],
          ["Pay Juniper", "thread:mine"],
        ],
      );
      assert.deepStrictEqual(own.find(({ title }) => title === "Answer the invite")?.event, {
        start: "2026-12-06T14:00",
        timeZone: "UTC",
        minutes: 45,
      });
      const { payment, media, event } = own.find(({ title }) => title === "Pay Juniper")!;
      assert.deepStrictEqual(
        { payment, media, event },
        {
          payment: {
            payee: "Juniper Paper Co.",
            amount: "462.50",
            currency: "USD",
            for: "Cotton rag",
            method: "PayPal",
            details: "changed",
          },
          media: {
            kind: "picture",
            count: 2,
            preview: { attachmentId: "small", mimeType: "image/png" },
          },
          event: { start: "2026-12-05T09:30", minutes: 45, timeZone: "UTC" },
        },
      );
      // Where the money goes, and what else is on the calendar, stay with the opened request.
      assert.notMatch(JSON.stringify(list), /juniper\.example|new address|Dentist/);
      const mine = { threadId: ThreadId.make("mine"), key: "fork:inbox:mine:0" };
      assert.strictEqual((yield* index.item(mine)).title, "Merge the fix");
      const history = yield* index.history();
      assert.deepStrictEqual(
        history.rows.filter(({ botId }) => botId === "thread:mine").map(({ title }) => title),
        ["Rerun it"],
      );
      const asked = list.rows.filter((row) => !own.includes(row));
      assert.deepStrictEqual(
        asked.map(({ title, itemId, reported, due, waiting, startedThreadId }) => ({
          title,
          itemId,
          reported,
          due,
          waiting: waiting?.who,
          startedThreadId,
        })),
        [
          // The thread it was taken into has finished, so it is back in the list.
          {
            title: "Accept the tent quote",
            itemId: "asked",
            reported: undefined,
            due: "2026-12-05",
            waiting: undefined,
            startedThreadId: undefined,
          },
          {
            title: "Price the pass",
            itemId: "held",
            reported: true,
            due: undefined,
            waiting: "Mimi",
            startedThreadId: undefined,
          },
        ],
      );
      assert.deepStrictEqual(
        list.updates.map(({ text, botId }) => [text, botId]),
        [["Ana booked Friday", "talent"]],
      );
      assert.notInclude(JSON.stringify(list), "private context");
      const ids = (rows: typeof list.briefings) => rows?.map(({ id, botId }) => [id, botId]);
      assert.deepStrictEqual(ids(list.briefings), [["fees-dec", "talent"]]);
      const past = yield* index.briefings({ threadId: ThreadId.make("talent") });
      assert.deepStrictEqual(ids(past.briefings), [
        ["holds", "talent"],
        ["fees-nov", "talent"],
      ]);
      // A finished series is reached from the history once nothing of it is in the list.
      assert.deepStrictEqual(ids((yield* index.history()).briefings), [["holds", "talent"]]);
      // A thread that is no longer a bot keeps its old copy to itself.
      assert.isEmpty((yield* index.briefings({ threadId: ThreadId.make("mine") })).briefings);

      const threadId = ThreadId.make("talent");
      const key = forkInboxItemRequestId(threadId, item("held"));
      assert.strictEqual(asked[1]?.key, key);
      const opened = yield* index.item({ threadId, key });
      assert.strictEqual(
        opened.item?.type === "user_input_request" && opened.item.questions[0]?.forkContext,
        "It arrived **today**.",
      );
      // A briefing names a question by an id that stays, and the question finds the newest one.
      const named = (id: string) =>
        Effect.map(index.item({ threadId, key: id }), ({ item: found, title, briefing: by }) => [
          found?.type === "user_input_request" ? found.requestId : null,
          found?.status,
          title,
          by?.id,
        ]);
      assert.deepStrictEqual(opened.briefing?.id, "fees-dec");
      assert.deepStrictEqual(list.briefings?.[0]?.requests, ["held", "fork:inbox:direct:0"]);
      assert.deepStrictEqual(yield* named("held"), [key, "waiting", "Price the pass", "fees-dec"]);
      assert.deepStrictEqual(yield* named("asked"), [
        "fork:inbox:tent:0",
        "waiting",
        "Accept the tent quote",
        "holds",
      ]);
      assert.deepStrictEqual(yield* named("paid"), [
        "fork:inbox:item:paid",
        "completed",
        "Accept the tent quote",
        "fees-nov",
      ]);
      assert.deepStrictEqual(yield* named("fork:inbox:direct:0"), [
        "fork:inbox:direct:0",
        "completed",
        "Rent it",
        "fees-dec",
      ]);
      assert.deepStrictEqual((yield* named("dropped")).slice(1), [
        "cancelled",
        "Accept dropped",
        "fees-nov",
      ]);
      const changed = forkInboxItemRequestId(threadId, item("held", { question: "Accept both?" }));
      assert.isNull((yield* index.item({ threadId, key: changed })).item);

      // Phones from before this list keep what they had.
      const { entries } = yield* yield* makeForkBotQueue;
      assert.deepStrictEqual(
        entries.map((entry) => entry.item.id),
        ["asked"],
      );
    }),
  );

  it.effect("finds a report's page only as an HTML render of the bot's own thread", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const tool = (threadId: string, id: string, toolName: string, output: object) =>
        sql`INSERT INTO orchestration_v2_projection_turn_items (
            turn_item_id, thread_id, ordinal, type, status, updated_at, payload_json,
            inline_work_output
          ) VALUES (${id}, ${threadId}, 1, 'dynamic_tool', 'completed', ${AT},
            ${JSON.stringify({ type: "dynamic_tool", toolName, output })}, 1)`;
      const page = (threadId: string, n: number) =>
        `${threadId}-0000000${n}-0000-4000-8000-000000000000-html`;
      const render = (attachmentId: string) => ({
        htmlRender: { attachmentId, title: "Usage", height: 900, heights: [[375, 1200]] },
        message: "Shown",
      });
      const models = ThreadId.make("models");
      yield* tool("models", "own", "mcp__t3-code__html_render", render(page("models", 1)));
      yield* tool("other", "theirs", "mcp__t3-code__html_render", render(page("other", 2)));
      yield* tool("models", "quoted", "mcp__t3-code__t3_thread_read", render(page("models", 3)));

      const find = findForkBriefingRender(sql, undefined);
      assert.deepStrictEqual(yield* find(models, page("models", 1)), {
        attachmentId: page("models", 1),
        title: "Usage",
        height: 900,
        heights: [[375, 1200]],
      });
      assert.isUndefined(yield* find(models, page("other", 2)));
      assert.isUndefined(yield* find(models, page("models", 3)));
    }),
  );
});

it.effect(
  "follows reopened Today links while open and once closed, and closes declined/cancelled secrets",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const AT_LATER = "2026-12-01T12:00:00.000Z";
      const threadRow = (id: string, botId: string, botReport?: Record<string, unknown>) =>
        sql`INSERT INTO orchestration_v2_projection_threads (
          thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
          created_at, updated_at, payload_json
        ) VALUES (
          ${id}, 'project-1', ${id}, 'codex', 'full-access', 'default', '2026-12-01T00:00:00.000Z', ${AT_LATER},
          ${JSON.stringify({
            id,
            botId,
            ...(botReport
              ? {
                  botReport: {
                    asks: 0,
                    status: "",
                    due: false,
                    reportedAt: AT_LATER,
                    ...botReport,
                  },
                }
              : {}),
          })}
        )`;
      const insertItem = (
        threadId: string,
        id: string,
        ordinal: number,
        type: "user_input_request" | "secret_request",
        status: string,
        payload: Record<string, unknown>,
      ) =>
        sql`INSERT INTO orchestration_v2_projection_turn_items (
          turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json
        ) VALUES (
          ${id}, ${threadId}, ${`node:${id}`}, ${ordinal}, ${type}, ${status}, ${AT_LATER},
          ${JSON.stringify(payload)}
        )`;
      const insertRuntime = (
        threadId: string,
        requestId: string,
        itemId: string,
        status: "pending" | "resolved",
      ) =>
        sql`INSERT INTO orchestration_v2_projection_runtime_requests (
          runtime_request_id, thread_id, node_id, kind, status, created_at, payload_json
        ) VALUES (
          ${requestId}, ${threadId}, ${`node:${itemId}`}, 'user_input', ${status}, ${AT_LATER}, '{}'
        )`;

      const tid = ThreadId.make("today-reopen-bot");
      const link = (key: string) => ({ threadId: tid, key });
      yield* threadRow(tid, "ops");
      yield* threadRow("today-chief", "chief", {
        today: {
          day: "1970-01-01",
          timeZone: "UTC",
          at: "1970-01-01T00:00:00.000Z",
          headline: "Today checks",
          lines: [
            {
              id: "reopen-live",
              title: "Reopened still open",
              why: "Taken back",
              section: "focus",
              links: [link("talk:live-1")],
            },
            {
              id: "reopen-done",
              title: "Reopened then answered",
              why: "Answered second time",
              section: "focus",
              links: [link("fork:inbox:done:1")],
            },
            {
              id: "secrets",
              title: "Declined and cancelled secrets",
              why: "No longer pending",
              section: "focus",
              links: [link("sec:declined"), link("sec:cancelled")],
            },
          ],
        },
      });

      // Reopened question whose replacement (fork:inbox:live:2) is still open in rows.
      yield* insertItem(tid, "item:live:1", 1, "user_input_request", "completed", {
        requestId: "fork:inbox:live:1",
        forkTalk: { id: "talk:live-1", turns: [] },
        forkReopenedAs: "fork:inbox:live:2",
        questions: [{ id: "q1", header: "H", question: "Live?", options: [] }],
      });
      yield* insertItem(tid, "item:live:2", 2, "user_input_request", "waiting", {
        requestId: "fork:inbox:live:2",
        questions: [{ id: "q1", header: "H", question: "Live?", options: [] }],
      });
      yield* insertRuntime(tid, "fork:inbox:live:2", "item:live:2", "pending");

      // Reopened question whose replacement (fork:inbox:done:2) was answered.
      yield* insertItem(tid, "item:done:1", 3, "user_input_request", "completed", {
        requestId: "fork:inbox:done:1",
        forkReopenedAs: "fork:inbox:done:2",
        questions: [{ id: "q2", header: "H", question: "Done?", options: [] }],
      });
      yield* insertItem(tid, "item:done:2", 4, "user_input_request", "completed", {
        requestId: "fork:inbox:done:2",
        questions: [{ id: "q2", header: "H", question: "Done?", options: [] }],
      });

      // Declined and cancelled secret requests.
      yield* insertItem(tid, "sec:declined", 5, "secret_request", "completed", {
        secretStatus: "declined",
        label: "API key",
      });
      yield* insertItem(tid, "sec:cancelled", 6, "secret_request", "cancelled", {
        secretStatus: "cancelled",
        label: "Token",
      });

      const index = yield* makeForkInboxIndex;
      const list = yield* index.list();
      // Live reopened link remaps to the active replacement requestId so it is not stranded.
      assert.deepStrictEqual(list.today?.lines[0]?.links, [link("fork:inbox:live:2")]);
      // Answered replacement + declined/cancelled secrets all appear in closed.
      assert.deepStrictEqual(list.today?.closed, [
        link("fork:inbox:done:1"),
        link("sec:declined"),
        link("sec:cancelled"),
      ]);
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("opens the draft that took a replaced one's place, and no later one", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const threadId = ThreadId.make("travel");
    yield* sql`
      INSERT INTO orchestration_v2_projection_threads (
        thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
        created_at, updated_at, payload_json
      ) VALUES (${threadId}, 'project-1', 'Band travel', 'codex', 'full-access', 'default', ${AT},
        ${AT}, '{}')`;
    const key = (ordinal: number) => `comma-draft:travel:${ordinal}`;
    const draft = (ordinal: number, draftStatus: string, conversationId = "erin") =>
      sql`INSERT INTO orchestration_v2_projection_turn_items (
          turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json
        ) VALUES (${key(ordinal)}, ${threadId}, 'node:draft', ${ordinal}, 'comma_draft',
          'completed', ${AT}, ${JSON.stringify({
            id: key(ordinal),
            threadId,
            runId: null,
            nodeId: "node:draft",
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal,
            status: "completed",
            title: null,
            startedAt: AT,
            completedAt: AT,
            updatedAt: AT,
            type: "comma_draft",
            conversationId,
            draftId: String(ordinal),
            draftUpdatedAt: 1,
            platform: "gmail",
            recipientName: "Erin",
            recipientAddress: "erin@example.com",
            text: "Hi",
            attachments: [],
            url: "https://comma.example/c",
            draftStatus,
          })})`;
    yield* draft(1, "superseded");
    yield* draft(2, "open", "someone-else");
    yield* draft(3, "superseded");
    yield* draft(4, "sent");
    yield* draft(5, "open");
    const index = yield* makeForkInboxIndex;
    const opened = (ordinal: number) =>
      Effect.map(index.item({ threadId, key: key(ordinal) }), ({ item: found }) => found?.id);
    assert.equal(yield* opened(1), key(4));
    assert.equal(yield* opened(4), key(4));
    assert.equal(yield* opened(5), key(5));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("opens a draft with the days of the request it carries out, and only those", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const threadId = ThreadId.make("scheduler");
    yield* sql`
      INSERT INTO orchestration_v2_projection_threads (
        thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
        created_at, updated_at, payload_json
      ) VALUES (${threadId}, 'project-1', 'Scheduler', 'codex', 'full-access', 'default', ${AT},
        ${AT}, '{}')`;
    let ordinal = 0;
    const insert = (id: string, type: string, more: object) =>
      sql`INSERT INTO orchestration_v2_projection_turn_items (
          turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json
        ) VALUES (${id}, ${threadId}, ${`node:${id}`}, ${++ordinal}, ${type}, 'completed', ${AT},
          ${JSON.stringify({
            id,
            threadId,
            runId: null,
            nodeId: `node:${id}`,
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal,
            status: "completed",
            title: null,
            startedAt: AT,
            completedAt: AT,
            updatedAt: AT,
            type,
            ...more,
          })})`;
    const option = (label: string) => ({ label, description: label });
    const request = (id: string, question: object, more: object = {}) =>
      insert(`item:${id}`, "user_input_request", {
        requestId: id,
        questions: [{ id: "q", header: "H", question: "Which?", options: [], ...question }],
        ...more,
      });
    const draft = (id: string, more: object) =>
      insert(id, "comma_draft", {
        conversationId: id,
        draftId: id,
        draftUpdatedAt: 1,
        platform: "gmail",
        recipientName: "Noor",
        recipientAddress: "noor@example.com",
        text: "Hi",
        attachments: [],
        url: "https://comma.example/c",
        draftStatus: "open",
        ...more,
      });
    const days = { timeZone: "America/Los_Angeles", readAt: AT };
    const calendar = {
      ...days,
      minutes: 30,
      from: "2026-12-07",
      to: "2026-12-08",
      events: [{ title: "Payroll", start: "2026-12-07T10:00", end: "2026-12-07T11:00" }],
      offers: [{ start: "2026-12-07T12:00", end: "2026-12-07T13:00" }],
    };
    const offered = {
      timeZone: days.timeZone,
      windows: [{ start: "2026-12-08T09:00", end: "2026-12-08T10:00" }],
    };
    const clash = {
      ...days,
      days: ["2026-12-07"],
      events: calendar.events,
      moves: [{ option: "Skip it", id: "evt", event: 0 }],
    };
    const answered = (pick: string, id: string) => ({
      questionAnswer: { requestId: id, answers: { q: pick }, attachmentsByQuestionId: {} },
    });
    yield* request("times", { forkCalendar: calendar }, { forkOffered: offered });
    yield* request(
      "clash",
      { forkClash: clash, options: ["Skip it", "Keep it"].map(option) },
      answered("Skip it\n\nbut nicely", "clash"),
    );
    yield* request(
      "words",
      { forkClash: clash, options: ["Skip it"].map(option) },
      answered("no idea", "words"),
    );
    yield* request(
      "settled",
      { forkClash: clash, options: ["Skip it"].map(option) },
      { ...answered("Skip it", "settled"), forkSettledAs: "You skip it." },
    );
    yield* request(
      "again",
      { forkCalendar: calendar },
      { forkOffered: offered, forkReopenedAs: "times" },
    );
    // Picked, which goes to the bot and leaves it open until the bot is done.
    const press = { id: "m", from: "user", text: "Skip it", at: AT, pick: "Skip it", revision: 1 };
    const pressed = { forkTalk: { id: "clash", messages: [press] } };
    const question = {
      forkClash: clash,
      forkRevision: 1,
      options: ["Skip it", "Keep it"].map(option),
    };
    yield* request("waits", question, { ...pressed, status: "waiting" });
    yield* request("done", question, { ...pressed, forkSettledAs: "You skip it." });
    yield* request("newer", { ...question, forkRevision: 2 }, { ...pressed, status: "waiting" });
    yield* draft("first", { forkFollows: "times" });
    yield* draft("moves", { forkFollows: "clash" });
    // To the same person about something else: the talk goes on, and the request does not.
    yield* draft("elsewhere", { forkTalk: { id: "clash", messages: [] } });
    yield* draft("unpicked", { forkFollows: "words" });
    yield* draft("typed", { forkFollows: "settled" });
    yield* draft("taken-back", { forkFollows: "again" });
    yield* draft("sent", { forkFollows: "times", draftStatus: "sent" });
    const index = yield* makeForkInboxIndex;
    const opened = (key: string) =>
      Effect.map(index.item({ threadId, key }), (result) => result.days);
    const times = (yield* opened("first"))?.times;
    assert.deepEqual(times?.offered, offered);
    assert.deepEqual(times?.calendar.events, calendar.events);
    assert.equal((yield* opened("moves"))?.clash?.pick, "Skip it");
    for (const key of ["waits", "done"]) {
      yield* draft(`after-${key}`, { forkFollows: key });
      assert.equal((yield* opened(`after-${key}`))?.clash?.pick, "Skip it", key);
    }
    yield* draft("after-newer", { forkFollows: "newer" });
    for (const key of ["after-newer", "elsewhere", "unpicked", "typed", "taken-back", "sent"])
      assert.isUndefined(yield* opened(key), key);
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("opens an item's own text with an answer that was only kept beside it", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const threadId = ThreadId.make("bookings");
    const said = (from: string, text: string) => ({ id: text, from, text, at: AT, revision: 1 });
    const words = said("user", "why October?");
    const talk = {
      id: "talk",
      messages: [said("bot", "Older."), words, said("bot", "It is full.")],
    };
    const update = { id: "u1", text: "The tour is booked", at: AT, story: "tour", talk };
    const report = { asks: 0, status: "", due: false, reportedAt: AT, updates: [update] };
    yield* sql`
      INSERT INTO orchestration_v2_projection_threads (
        thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
        created_at, updated_at, payload_json
      ) VALUES (${threadId}, 'project-1', 'Bookings', 'codex', 'full-access', 'default', ${AT},
        ${AT}, ${JSON.stringify({ botId: "bookings", botReport: report })})`;
    const draft = (id: string, draftStatus: string, messages = talk.messages) => ({
      id,
      threadId,
      type: "comma_draft",
      draftStatus,
      forkContext: "He asked about March.",
      forkTalk: { ...talk, messages },
    });
    const open = draft("comma-draft:open", "open");
    for (const item of [
      open,
      draft("comma-draft:sent", "sent"),
      draft("comma-draft:unanswered", "open", [words]),
    ])
      yield* sql`INSERT INTO orchestration_v2_projection_turn_items (
          turn_item_id, thread_id, ordinal, type, status, updated_at, payload_json
        ) VALUES (${item.id}, ${threadId}, 1, 'comma_draft', 'completed', ${AT},
          ${JSON.stringify(item)})`;

    // At the first start, it is brought back as an item is whose bot was at work.
    const returned: string[] = [];
    yield* Effect.scoped(
      Effect.gen(function* () {
        const reactor = yield* ForkInboxTalkReactor.ForkInboxTalkReactor;
        yield* reactor.start();
        yield* Effect.yieldNow;
        yield* reactor.drain;
      }).pipe(
        Effect.provide(
          ForkInboxTalkReactor.layer.pipe(
            Layer.provide(
              Layer.succeed(Orchestrator.OrchestratorV2, {
                streamDomainEvents: Stream.never,
                dispatch: ((command: ForkInboxAct) =>
                  Effect.sync(() => {
                    if (command.change.type === "return") returned.push(command.change.requestId);
                  })) as never,
              } as never),
            ),
          ),
        ),
      ),
    );
    assert.deepEqual(returned.toSorted(), ["comma-draft:open", "comma-draft:sent"]);

    const back = (item: object) =>
      returnInboxTalk(threadId, RuntimeRequestId.make("comma-draft:open"), {
        getTurnItem: () => Effect.succeed(item),
      } as never);
    const [event] = yield* back(open);
    assert.deepInclude(event!.payload, {
      forkContext: "It is full.\n\nHe asked about March.",
      forkTalk: { id: "talk", messages: [words] },
    });
    // Once is enough, and a closed one keeps its text.
    assert.lengthOf(yield* back(event!.payload), 0);
    assert.lengthOf(yield* back(draft("comma-draft:sent", "sent")), 0);

    yield* sql`DELETE FROM fork_item_moves WHERE name = 'updates'`;
    yield* moveForkItems(sql);
    const index = yield* makeForkInboxIndex;
    const opened = yield* index.item({ threadId, key: "update:tour" });
    assert.equal(opened.update?.body, "It is full.");
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
