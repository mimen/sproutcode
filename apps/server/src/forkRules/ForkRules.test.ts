// fork: rules. Every rule, bot and name here is made up.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { MessageId, RunId } from "@t3tools/contracts/baseSchemas";
import { ForkRuleId } from "@t3tools/contracts/forkRules";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import { withoutForkTypedReplyRules } from "@t3tools/provider-core/server/forkInboxInstructions";
import { forkTurnInstructions } from "../orchestration-v2/ForkCollabReactor.ts";
import * as ForkBots from "../orchestration-v2/ForkBots.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import { makeForkRules } from "./ForkRules.ts";
import { recordForkRuleUpdates, recordForkRuleUses } from "./forkRuleUses.ts";
import { parseForkRules } from "./forkRulesFile.ts";
import { makeForkRulesReader } from "./readForkRules.ts";

const repairs = (words = "Mend what is broken without asking.") => `
[[rule]]
id = "r1"
name = "Small repairs"
for = "everyone"
words = "${words}"
limits = ["Nothing anyone would notice."]
since = 2026-12-14
`;
const FILE = `keeper = "keeper"
${repairs()}
[[rule]]
id = "r2"
name = "Lost parcels"
for = ["post"]
words = "Refund a lost parcel, up to $20."
`;
const PULL = "https://github.com/acme/lanterns/pull";
const r1 = ForkRuleId.make("r1");
const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T00:00:00.000Z`;

/** The real files and database. Only the threads that are told something are stood in for. */
const withRules = <A, E, R>(
  use: (input: {
    readonly sent: Array<readonly [string, string | undefined, string]>;
    readonly write: (contents: string) => Effect.Effect<void>;
  }) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "fork-rules-" });
    yield* fs.makeDirectory(path.join(dir, "_fleet"));
    yield* fs.writeFileString(path.join(dir, "post.md"), "Look after parcels. r2 is yours.");
    const write = (contents: string) =>
      Effect.orDie(fs.writeFileString(path.join(dir, "_fleet", "rules.toml"), contents));
    yield* write(FILE);
    const sent: Array<readonly [string, string | undefined, string]> = [];
    // oxlint-disable-next-line t3code/no-mock-soup-in-tests -- who is told, without running an agent
    const threads = Layer.mock(Threads.ThreadManagementService)({
      sendToThread: ({ threadId, mode, text }) =>
        Effect.sync(() => void sent.push([threadId, mode, text])) as never,
    });
    return yield* use({ sent, write }).pipe(
      Effect.provide(
        ForkBots.layer.pipe(
          Layer.provideMerge(threads),
          Layer.provideMerge(ServerSettings.layerTest({ forkBotsDirectory: dir })),
          Layer.provideMerge(SqlitePersistence.layerMemory),
          Layer.provideMerge(NodeServices.layer),
        ),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const thread = Effect.fn("test.thread")(function* (id: string, state: object = {}) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO orchestration_v2_projection_threads (
      thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
      created_at, updated_at, archived_at, deleted_at, payload_json
    ) VALUES (${id}, 'project-1', ${id}, 'codex', 'full-access', 'default', ${day(1)}, ${day(1)},
      NULL, NULL, ${JSON.stringify(state)})`;
});
const running = Effect.fn("test.running")(function* (threadId: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO orchestration_v2_projection_runs (run_id, thread_id, ordinal, provider, status, requested_at, payload_json)
    VALUES (${`run:${threadId}`}, ${threadId}, 1, 'codex', 'running', ${day(1)}, '{}')`;
});
/** A run that is over, with its replies. */
const ran = Effect.fn("test.ran")(function* (
  threadId: string,
  n: number,
  ...replies: readonly string[]
) {
  const sql = yield* SqlClient.SqlClient;
  const run = RunId.make(`${threadId}:${n}`);
  for (const [at, text] of replies.entries())
    yield* sql`
      INSERT INTO orchestration_v2_projection_messages (
        message_id, thread_id, run_id, role, streaming, created_at, updated_at, payload_json
      ) VALUES (${`${run}:${at}`}, ${threadId}, ${run}, 'assistant', 0, ${day(n)}, ${day(n)},
        ${JSON.stringify({ text })})`;
  yield* recordForkRuleUses(sql, run, yield* makeForkRulesReader(sql));
});

it("leaves out a rule that is incomplete, and says so", () => {
  const { rules, problems } = parseForkRules(`${FILE}${repairs()}
[[rule]]
id = "r3"
name = "Albums"
words = "Put albums online."
[[rule]]
id = "own-repairs"
name = "Own repairs"
for = "everyone"
words = "Mend."
`);
  assert.deepEqual(
    rules.map(({ id, since }) => [id, since]),
    [
      ["r1", "2026-12-14"],
      ["r2", undefined],
    ],
  );
  assert.deepEqual(problems, [
    "r1: its id is taken",
    "r3: nobody it is for",
    "own-repairs: no id like r1",
  ]);
  assert.deepEqual(parseForkRules("[[rule]").rules, []);
});

it.effect("counts an act once, and a merge only once it happened", () =>
  withRules(({ write }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const rules = yield* makeForkRules;
      const links = (...pulls: ReadonlyArray<readonly [number, string]>) => ({
        pullRequests: pulls.map(([n, state]) => ({ url: `${PULL}/${n}`, snapshot: { state } })),
      });
      yield* thread("lamps", { botId: "lamps", ...links([61, "merged"], [62, "open"]) });
      yield* thread("parent");
      yield* ran("lamps", 2, "Looking.", `Merged [#61](${PULL}/61) [Small repairs](rule:r1)`);
      yield* ran("parent", 3, `Lamps merged [the fix](${PULL}/61/files). [Small repairs](rule:r1)`);
      yield* ran("lamps", 4, `[#62](${PULL}/62) waits for your yes under [Small repairs](rule:r1)`);
      yield* ran("lamps", 5, "Tightened a screw. [Small repairs](rule:r1)", "[Gone](rule:r9)");
      const read = rules.read({ ruleId: r1 });
      const { uses, useCount, followers } = yield* read;
      assert.deepEqual(
        uses.map(({ threadId, messageId, about, landed }) => [
          threadId,
          messageId,
          about?.label,
          landed,
        ]),
        [
          ["lamps", "lamps:5:0", undefined, undefined],
          ["lamps", "lamps:2:1", "#61", true],
        ] as never,
      );
      assert.equal(useCount, 2);
      assert.isUndefined(followers);

      // Later the rule reads differently. What was done before shows how it read then.
      yield* write(repairs("Mend only lamps."));
      const message = MessageId.make("parent:3:0");
      const now = yield* rules.read({ ruleId: r1, messageId: message });
      assert.equal(now.words, "Mend only lamps.");
      assert.equal(now.before?.words, "Mend what is broken without asking.");
      yield* write(FILE);
      assert.isUndefined((yield* rules.read({ ruleId: r1, messageId: message })).before);

      yield* sql`UPDATE orchestration_v2_projection_threads
        SET payload_json = ${JSON.stringify(links([62, "merged"]))} WHERE thread_id = 'parent'`;
      assert.equal((yield* read).useCount, 3);
      const unknown = yield* Effect.flip(rules.read({ ruleId: ForkRuleId.make("r9") }));
      assert.equal(unknown.reason, "unknown");
    }),
  ),
);

it.effect("counts what a bot tells only in an update, and once with its reply", () =>
  withRules(({ sent: _sent }) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const rules = yield* makeForkRules;
      const tell = (threadId: string, text: string, url?: string) =>
        Effect.flatMap(makeForkRulesReader(sql), (file) =>
          recordForkRuleUpdates(sql, threadId, [{ text, ...(url ? { url } : {}) }], file),
        );
      const pull = { url: `${PULL}/70`, snapshot: { state: "merged" } };
      yield* thread("post", { botId: "post", pullRequests: [pull] });
      yield* running("post");
      yield* tell("post", "Refunded L-20, $18 [Lost parcels](rule:r2)");
      yield* tell("post", "Mended the map [Small repairs](rule:r1)", `${PULL}/70`);
      yield* tell("post", "Nothing was done under a rule");
      const read = (ruleId: ForkRuleId) =>
        Effect.map(rules.read({ ruleId }), ({ uses }) =>
          uses.map(({ messageId, passage, landed }) => [messageId, passage, landed]),
        );
      const r2 = ForkRuleId.make("r2");
      assert.deepEqual(yield* read(r2), [[undefined, "Refunded L-20, $18", undefined]]);
      assert.deepEqual(yield* read(r1), [[undefined, "Mended the map", true]]);

      // The same run's reply tells of both again.
      const message = (id: string, text: string) => sql`
        INSERT INTO orchestration_v2_projection_messages (
          message_id, thread_id, run_id, role, streaming, created_at, updated_at, payload_json
        ) VALUES (${id}, 'post', 'run:post', 'assistant', 0, ${day(9)}, ${day(9)},
          ${JSON.stringify({ text })})`;
      yield* message("one", "The parcel is refunded in full. [Lost parcels](rule:r2)");
      yield* message("two", `[Map](${PULL}/70) is fine again now. [Small repairs](rule:r1)`);
      yield* recordForkRuleUses(sql, RunId.make("run:post"), yield* makeForkRulesReader(sql));
      assert.deepEqual(yield* read(r2), [
        [MessageId.make("one"), "The parcel is refunded in full.", undefined],
      ]);
      assert.deepEqual(yield* read(r1), [[MessageId.make("two"), "is fine again now.", true]]);
    }),
  ),
);

it.effect("a stop holds at once, for everyone at work under the rule", () =>
  withRules(({ sent, write }) =>
    Effect.gen(function* () {
      const rules = yield* makeForkRules;
      const bots = yield* ForkBots.ForkBots;
      const r2 = ForkRuleId.make("r2");
      for (const botId of ["post", "lamps", "keeper"]) yield* thread(botId, { botId });
      yield* thread("plain");
      yield* thread("asleep");
      for (const id of ["post", "lamps", "plain"]) yield* running(id);
      const block = Effect.map(ForkBots.forkBotInstructions(bots, "post"), (text) => text ?? "");
      assert.include(yield* block, "- Lost parcels (r2): Refund a lost parcel, up to $20.");
      assert.notInclude(yield* block, "Small repairs");

      const state = yield* rules.stop({ ruleId: r2, stopped: true });
      assert.equal(state.state, "stopped");
      assert.deepEqual(
        sent.map(([to, mode]) => [to, mode]),
        [
          ["post", "steer"],
          ["keeper", "queue"],
        ],
      );
      assert.include(sent[0]![2], "Do nothing more under it");
      assert.include(yield* block, "ask before you act as they say: Lost parcels (r2).");
      assert.notInclude(yield* block, "up to $20");
      // A second press changes nothing.
      yield* rules.stop({ ruleId: r2, stopped: true });
      assert.lengthOf(sent, 2);

      yield* TestClock.adjust("30 seconds");
      assert.equal((yield* rules.stop({ ruleId: r2, stopped: false })).state, "active");
      assert.lengthOf(sent, 4);
      assert.include(yield* block, "up to $20");

      sent.length = 0;
      yield* rules.stop({ ruleId: r1, stopped: true });
      assert.sameMembers(
        sent.map(([to]) => to),
        ["post", "lamps", "plain", "keeper"],
      );
      assert.include(yield* block, "ask before you act as they say: Small repairs (r1).");
      // An ordinary thread has the rule from its instructions, so it hears of the stop with a message.
      const told = (state: object, text: string) =>
        Effect.map(
          forkTurnInstructions(bots, state as never, { text } as never),
          ({ message }) => message?.text,
        );
      assert.include(
        yield* told({}, "Mend the door"),
        "Mend the door\n\n[T3 Code: how to handle this]\n- The user stopped the rule Small repairs (r1).",
      );
      assert.equal(
        withoutForkTypedReplyRules((yield* told({}, "Mend the door")) ?? ""),
        "Mend the door",
      );
      assert.isUndefined(yield* told({}, "/compact"));
      assert.isUndefined(yield* told({ botId: "post" }, "Mend the door"));
      yield* TestClock.adjust("2 minutes");
      const late = yield* Effect.flip(rules.stop({ ruleId: r1, stopped: false }));
      assert.equal(late.reason, "too_late");
      // Other words alone do not start it again. A later start does.
      yield* write(repairs("Mend only lamps."));
      assert.equal((yield* rules.list).rules[0]?.state, "stopped");
      yield* write(`${repairs()}started = 2099-01-01T00:00:00Z\n`);
      assert.equal((yield* rules.list).rules[0]?.state, "active");
      assert.isUndefined(yield* told({}, "Mend the door"));
    }),
  ),
);
