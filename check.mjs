#!/usr/bin/env node
// Checks the move of tasks and updates into fork_items on a COPY of a database. Made for big ones: it
// reads row by row and keeps only hashes. Prints counts, ids, differences and times, never a text.
//   node check.mjs --db <copy.sqlite> --new <checkout of t3/fork-items> [--older <checkout of a release>]
// It changes the copy. It refuses a database inside a userdata folder, and never copies one itself.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const arg = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : path.resolve(process.argv[at + 1]);
};
const db = arg("db"), fresh = arg("new"), older = arg("older");
if (!db || !fresh) throw new Error("Give --db and --new.");
if (fs.realpathSync(db).split(path.sep).includes("userdata")) throw new Error("That is a live database's folder. Give a copy somewhere else.");

const WORKER = String.raw`
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as SqlClient from "effect/sql/SqlClient";
import { createHash } from "node:crypto";
import * as Sqlite from "../src/persistence/Sqlite.ts";
import { makeForkInboxIndex } from "../src/orchestration-v2/ForkInboxIndex.ts";
const [, , step, db, arg] = process.argv as string[];
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value, (_k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v) ?? "").digest("hex").slice(0, 16);
const lines: string[] = [];
const program = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const openMs = Math.round(performance.now() - startedAt);
  const index = yield* makeForkInboxIndex;
  const listAt = performance.now();
  const { updates } = yield* index.list();
  const out: Record<string, unknown> = { openMs, listMs: Math.round(performance.now() - listAt), listed: updates.map((u) => [u.threadId, u.id, hash(u)]) };
  if (step === "again") {
    const { moveForkItems } = yield* Effect.promise(() => import("../src/forkItems/" + "moveForkItems.ts"));
    const times: number[] = [];
    for (let i = 0; i < 15; i++) { const at = performance.now(); yield* moveForkItems(sql); times.push(performance.now() - at); }
    out.idleMs = times.sort((a, b) => a - b)[7]!.toFixed(1);
  }
  if (step === "older-writes") {
    // What the older build does with any change to a thread: read by its own schema, write it back.
    const contracts = "../../../packages/contracts/src/";
    const { ForkBotReport } = yield* Effect.promise(() => import(contracts + "forkBots.ts"));
    const { clearForkUpdates } = yield* Effect.promise(() => import(contracts + "forkUpdates.ts"));
    const Schema = yield* Effect.promise(() => import("effect/Schema"));
    const Json = Schema.fromJsonString(ForkBotReport);
    const rows = yield* sql<{ id: string; report: string }>${"`"}SELECT thread_id AS id, json_extract(payload_json, '$.botReport') AS report FROM orchestration_v2_projection_threads
      WHERE deleted_at IS NULL AND json_valid(payload_json) AND json_type(payload_json, '$.botReport.updates') = 'array'${"`"};
    const cleared: string[] = [];
    for (const { id, report } of rows) {
      const decoded = Schema.decodeUnknownSync(Json)(report) as any;
      const first = decoded.updates?.[0]?.id;
      // One read per bot, and every report through the older schema.
      const next = first && cleared.length < 3 ? clearForkUpdates(decoded, new Set([first])) : decoded;
      if (next !== decoded) cleared.push(id + " " + first);
      yield* sql${"`"}UPDATE orchestration_v2_projection_threads SET payload_json = json_set(payload_json, '$.botReport', json(${"$"}{Schema.encodeSync(Json)(next)})) WHERE thread_id = ${"$"}{id}${"`"};
    }
    out.cleared = cleared;
    out.rewritten = rows.length;
  }
  return out;
});
const logger = Logger.make(({ message, logLevel }) => { const text = JSON.stringify(message); if (/fork items|tables of an older build/.test(text)) lines.push(String((logLevel as any)?.label ?? logLevel) + " " + text.slice(0, 2000)); });
const startedAt = performance.now();
const layer = Sqlite.layerFromPath(db!).pipe(Layer.provideMerge(NodeServices.layer), Layer.provideMerge(Logger.layer([logger])));
Effect.runPromise(program.pipe(Effect.provide(layer as any), Effect.scoped) as any).then(
  (out: any) => { console.log("RESULT " + JSON.stringify({ ...out, totalMs: Math.round(performance.now() - startedAt), lines })); process.exit(0); },
  (error) => { console.log("FAILED " + String(error).slice(0, 1500)); process.exit(1); });
`;
function run(checkout, step) {
  const file = path.join(checkout, "apps/server/scripts/zz-items-check.ts");
  fs.writeFileSync(file, WORKER);
  try {
    const done = spawnSync(process.execPath, ["--no-warnings", file, step, db], { cwd: path.join(checkout, "apps/server"), encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, T3CODE_HOME: undefined } });
    const line = (done.stdout ?? "").split("\n").find((one) => /^(RESULT|FAILED) /.test(one));
    if (!line?.startsWith("RESULT ")) throw new Error(`${step} on ${checkout}: ${line ?? (done.stderr || done.stdout || "nothing said").slice(-1500)}`);
    return JSON.parse(line.slice(7));
  } finally {
    fs.rmSync(file, { force: true });
  }
}
const { DatabaseSync } = await import("node:sqlite");
const { createHash } = await import("node:crypto");
const has = (database, table) => database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table) !== undefined;
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value;
const hash = (value) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex").slice(0, 16);
/** Ids and hashes of everything, by where it is kept. */
function look() {
  const database = new DatabaseSync(db, { readOnly: true });
  const seen = { updates: new Map(), oldTasks: new Map(), rows: new Map(), tasks: new Map(), history: 0, oldHistory: 0, reviews: 0, deleted: 0 };
  const live = new Set();
  for (const row of database.prepare("SELECT thread_id AS id, deleted_at AS deleted FROM orchestration_v2_projection_threads").iterate()) if (!row.deleted) live.add(row.id);
  for (const { id, unread, read } of database.prepare(`SELECT thread_id AS id, json_extract(payload_json, '$.botReport.updates') AS unread, json_extract(payload_json, '$.botReport.pastUpdates') AS read
    FROM orchestration_v2_projection_threads WHERE json_valid(payload_json) AND (json_type(payload_json, '$.botReport.updates') = 'array' OR json_type(payload_json, '$.botReport.pastUpdates') = 'array')`).iterate()) {
    if (!live.has(id)) { seen.deleted++; continue; }
    const both = [...JSON.parse(read ?? "[]").map((u) => ["read", u]), ...JSON.parse(unread ?? "[]").map((u) => ["unread", u])];
    both.forEach(([state, update], at) => { if (update.review) seen.reviews++; seen.updates.set(`${id} ${state} ${update.id}`, `${at} ${hash(update)}`); });
  }
  if (has(database, "fork_items")) {
    const places = new Map();
    for (const row of database.prepare("SELECT thread_id AS id, state, content_json AS content, talk_json AS talk, with_bot_since AS since FROM fork_items WHERE type = 'update' ORDER BY thread_id, position").iterate()) {
      const at = places.get(row.id) ?? 0; places.set(row.id, at + 1);
      const talk = row.talk && { ...JSON.parse(row.talk), ...(row.since ? { waitingSince: row.since } : {}) };
      const update = { ...JSON.parse(row.content), ...(talk ? { talk } : {}) };
      seen.rows.set(`${row.id} ${row.state} ${update.id}`, `${at} ${hash(update)}`);
    }
    for (const row of database.prepare("SELECT item_id AS id, thread_id, bot_id, state, version, content_json, result_json, created_at, updated_at, tell_at, snoozed_until, with_bot_since AS waiting_since FROM fork_items WHERE type = 'task'").iterate()) seen.tasks.set(row.id, `${row.state} v${row.version} ${hash(row)}`);
    seen.history = database.prepare("SELECT count(*) AS n FROM fork_item_history").get().n;
  }
  if (has(database, "fork_tasks")) {
    const columns = new Set(database.prepare("SELECT name FROM pragma_table_info('fork_tasks')").all().map(({ name }) => name));
    const late = (name) => (columns.has(name) ? name : `NULL AS ${name}`);
    for (const row of database.prepare(`SELECT task_id AS id, thread_id, bot_id, state, version, content_json, result_json, created_at, updated_at, tell_at, ${late("snoozed_until")}, ${late("waiting_since")} FROM fork_tasks`).iterate()) seen.oldTasks.set(row.id, `${row.state} v${row.version} ${hash(row)}`);
    seen.oldHistory = database.prepare("SELECT count(*) AS n FROM fork_task_history").get().n;
  }
  database.close();
  return seen;
}
let wrong = 0;
const say = (ok, what) => { if (!ok) wrong++; console.log(`${ok ? "ok   " : "WRONG"} ${what}`); };
const differences = (left, right) => [...new Set([...left.keys(), ...right.keys()])].filter((key) => left.get(key) !== right.get(key));
const same = (what, left, right) => { const ids = differences(left, right); say(ids.length === 0, `${what}: ${left.size} and ${right.size}${ids.length ? `, ${ids.length} differ: ${ids.slice(0, 20).map((id) => `${id} [${left.get(id) ?? "missing"} | ${right.get(id) ?? "missing"}]`).join("; ")}` : ""}`); };
const logged = (out) => out.lines.forEach((line) => console.log(`      log: ${line}`));
const wasMoved = (() => { const database = new DatabaseSync(db, { readOnly: true }); const done = has(database, "fork_item_moves") && database.prepare("SELECT count(*) AS n FROM fork_item_moves").get().n > 0; database.close(); return done; })();
const size = (fs.statSync(db).size / 2 ** 30).toFixed(2);
const before = look();
console.log(`database ${size} GB. Updates ${before.updates.size} (${before.reviews} reviews), tasks ${before.oldTasks.size}, task history ${before.oldHistory}, threads deleted with updates ${before.deleted}`);

const first = run(fresh, "first"); logged(first);
const moved = look();
console.log(`time  first start: open ${first.openMs} ms with everything a start does, Inbox list ${first.listMs} ms`);
if (wasMoved) console.log("      this copy had moved before, so the first start is not a first move");
say((wasMoved || first.lines.some((line) => line.includes("fork items: moved"))) && !first.lines.some((line) => line.includes("MOVE FAILED")), "the move says it is done");
same("updates, report before and rows after", before.updates, moved.rows);
same("updates, report before and report after", before.updates, moved.updates);
const ended = [...before.oldTasks.keys()].filter((id) => !moved.oldTasks.has(id));
console.log(`      tasks that ended with their deleted thread: ${ended.join(", ") || "none"}`);
same("tasks, old table before and rows after", new Map([...before.oldTasks].filter(([id]) => !ended.includes(id))), new Map([...moved.tasks].filter(([, state]) => !/^(paid|refused) /.test(state))));
say(moved.history === moved.oldHistory, `task history: ${moved.oldHistory} and ${moved.history}`);

const again = run(fresh, "again"); logged(again);
const twice = look();
console.log(`time  next start with nothing to do: open ${again.openMs} ms, of that the move ${again.idleMs} ms (median of 15)`);
same("updates after a second start", moved.rows, twice.rows);
same("tasks after a second start", moved.tasks, twice.tasks);
say(JSON.stringify(first.listed) === JSON.stringify(again.listed), `the Inbox lists the same updates: ${again.listed.length}`);

if (older) {
  const old = run(older, "older-writes"); logged(old);
  const ids = (out) => out.listed.map(([thread, id]) => `${thread} ${id}`);
  // A release from before reviews lists none, which is so without the move too.
  const reviewless = new Set(differences(new Map(ids(again).map((id) => [id, 1])), new Map(ids(old).map((id) => [id, 1]))));
  console.log(`      the older build opened it in ${old.openMs} ms and lists ${old.listed.length} updates. Not listed there: ${reviewless.size ? `${reviewless.size}, such as ${[...reviewless].slice(0, 3).join(", ")}` : "none"}`);
  say(ids(old).every((id) => ids(again).includes(id)), "every update it lists is one of ours");
  const back = run(fresh, "first"); logged(back);
  const expected = ids(again).filter((id) => !old.cleared.includes(id));
  say(JSON.stringify(expected) === JSON.stringify(ids(back)), `after it read ${old.cleared.length} and rewrote ${old.rewritten} reports, we list ${back.listed.length}, expected ${expected.length}`);
  const last = look();
  same("updates, rows and reports after the older build", last.rows, last.updates);
  same("tasks after the older build", twice.tasks, last.tasks);
  say(last.reviews === moved.reviews, `reviews keep their mark: ${moved.reviews} and ${last.reviews}`);
}
console.log(wrong ? `${wrong} WRONG` : "all ok");
process.exit(wrong ? 1 : 0);
