// oxlint-disable effecttsgo/node-builtin-import -- links and real files are what is tested.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { forkBotReport } from "@t3tools/contracts/forkBots";
import type { ForkBotUpdateSent } from "@t3tools/contracts/forkUpdates";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { makeForkInboxIndex } from "./ForkInboxIndex.ts";
import * as ForkUpdateContents from "./ForkUpdateContents.ts";
import { packForkUpdateContents } from "./forkUpdateContentsTable.ts";
import * as ProjectionMaintenance from "./ProjectionMaintenance.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

const AT = "2026-12-03T10:00:00.000Z";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const threadId = ThreadId.make("bookings-bot");

const layer = Layer.mergeAll(
  ForkUpdateContents.layer,
  ProjectionMaintenance.layer,
  ProjectionStore.layer,
).pipe(
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-fork-updates-" })),
  Layer.provideMerge(NodeServices.layer),
  Layer.provideMerge(NodeCrypto.layer),
);

/** A bot thread working in its own folder, outside the temp folder's rules only by its root. */
const setUp = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const fileSystem = yield* FileSystem.FileSystem;
  const contents = yield* ForkUpdateContents.ForkUpdateContents;
  const { attachmentsDir } = yield* ServerConfig.ServerConfig;
  yield* fileSystem.makeDirectory(attachmentsDir, { recursive: true });
  const folder = yield* fileSystem.makeTempDirectoryScoped({ prefix: "bookings-" });
  const save = (updates: readonly ForkBotUpdateSent[], deletedAt: string | null = null) =>
    Effect.gen(function* () {
      const botReport = forkBotReport(
        { asks: 0, due: false, status: "", updates },
        DateTime.makeUnsafe(AT),
      );
      yield* sql`DELETE FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}`;
      yield* sql`
        INSERT INTO orchestration_v2_projection_threads (
          thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
          created_at, updated_at, archived_at, deleted_at, payload_json
        ) VALUES (${threadId}, 'project-1', 'Bookings', 'codex', 'full-access', 'default', ${AT},
          ${AT}, NULL, ${deletedAt},
          ${JSON.stringify({ botId: "bookings", worktreePath: folder, botReport })})`;
    });
  yield* save([]);
  return { sql, contents, folder, attachmentsDir, save };
});
const rows = Effect.flatMap(
  SqlClient.SqlClient,
  (sql) => sql<{ readonly update_id: string }>`SELECT update_id FROM fork_update_contents`,
);

it.effect("saves the body before the report, and opens as a headline when it is missing", () =>
  Effect.gen(function* () {
    const { sql, contents, save } = yield* setUp;
    const { updates, notes } = yield* contents.prepare(threadId, [
      {
        text: "Maya said yes to February 13",
        url: "https://example.com/hold",
        body: "Her manager accepted this morning.",
        story: "maya",
        detail: { type: "payment", amount: "$6,500", lines: ["Doors: 7:45 PM", "Paid"] },
      },
    ]);
    assert.isEmpty(notes);
    // Nothing points at it yet, and it is already there.
    assert.deepEqual(
      (yield* rows).map((row) => row.update_id),
      updates.map(({ id }) => id),
    );
    assert.notInclude(JSON.stringify(updates), "manager");
    yield* save(updates);
    // It moves with its thread.
    const report = forkBotReport(
      { asks: 0, due: false, status: "", updates },
      DateTime.makeUnsafe(AT),
    );
    const packed = yield* packForkUpdateContents(sql, threadId, report);
    yield* sql`DELETE FROM fork_update_contents`;
    yield* contents.receive(threadId, packed);
    const index = yield* makeForkInboxIndex;
    const [row] = (yield* index.list()).updates;
    assert.deepInclude(row, { story: "maya", detail: "payment" });
    const open = Effect.map(index.item({ threadId, key: "update:maya" }), ({ item, update }) => {
      assert.isNull(item);
      return update;
    });
    assert.deepInclude(yield* open, {
      body: "Her manager accepted this morning.",
      detail: {
        type: "payment",
        amount: "$6,500",
        lines: [
          { label: "Doors", value: "7:45 PM" },
          { label: "Paid", value: "" },
        ],
      },
    });
    // An older server, a rebuilt database or a moved thread.
    yield* sql`DELETE FROM fork_update_contents`;
    const bare = yield* open;
    assert.equal(bare?.text, "Maya said yes to February 13");
    assert.equal(bare?.url, "https://example.com/hold");
    assert.notProperty(bare, "body");
    yield* sql`DROP TABLE fork_update_contents`;
    assert.equal((yield* open)?.text, "Maya said yes to February 13");
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("sends an update without a file it must not share, and says why", () =>
  Effect.gen(function* () {
    const { contents, folder, attachmentsDir } = yield* setUp;
    const file = (name: string, bytes: Buffer = PNG) => {
      const path = NodePath.join(folder, name);
      NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
      NodeFS.writeFileSync(path, bytes);
      return path;
    };
    const real = file("rig.png");
    const link = NodePath.join(folder, "link.png");
    NodeFS.symlinkSync(real, link);
    file("inside/rig.png");
    NodeFS.symlinkSync(NodePath.join(folder, "inside"), NodePath.join(folder, "linked"));
    const send = (path: string) =>
      contents.prepare(threadId, [
        {
          text: `The rig is up ${path}`,
          body: "It went up at two.",
          detail: { type: "file", path, alt: "The stage" },
        },
      ]);
    for (const [path, why] of [
      [link, /through a link/],
      [NodePath.join(folder, "linked/rig.png"), /through a link/],
      // Refused by place alone, whether or not there is such a file.
      ["/var/lib/private.png", /working folder/],
      [`${folder}/../../../../../../var/lib/private.png`, /working folder/],
      [file("script.png", Buffer.from("#!/bin/sh\necho hi\n")), /not what \.png says/],
      [file("photo.pdf"), /not what \.pdf says/],
      [file("page.html", Buffer.from("<script>")), /Only .* files/],
      [NodePath.join(folder, "none.png"), /no file/],
      ["rig.png", /absolute path/],
    ] as const) {
      const { updates, notes } = yield* send(path);
      assert.lengthOf(updates, 1, path);
      assert.isTrue(updates[0]?.content, path);
      assert.notProperty(updates[0], "detail", path);
      assert.match(notes[0] ?? "", why, path);
    }
    assert.isEmpty(NodeFS.readdirSync(attachmentsDir));

    const sent = yield* send(real);
    assert.isEmpty(sent.notes);
    assert.equal(sent.updates[0]?.detail, "file");
    const [copy] = NodeFS.readdirSync(attachmentsDir);
    assert.match(copy ?? "", /^bookings-bot-[0-9a-f-]+\.png$/);
    assert.isTrue(NodeFS.readFileSync(NodePath.join(attachmentsDir, copy!)).equals(PNG));
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("keeps what a report points at, and removes the rest with its files", () =>
  Effect.gen(function* () {
    const { sql, contents, folder, attachmentsDir, save } = yield* setUp;
    const path = NodePath.join(folder, "rig.png");
    NodeFS.writeFileSync(path, PNG);
    const detail = { type: "file" as const, path, alt: "The stage" };
    const { updates } = yield* contents.prepare(threadId, [
      { text: "Kept", detail },
      { text: "Dropped", detail },
    ]);
    const kept = updates[0]!;
    yield* save([kept]);
    // The report that names it may still be on its way.
    yield* contents.sweep(threadId);
    assert.lengthOf(yield* rows, 2);
    yield* TestClock.adjust("2 hours");
    yield* contents.sweep(threadId);
    assert.deepEqual(
      (yield* rows).map((row) => row.update_id),
      [kept.id!],
    );
    assert.lengthOf(NodeFS.readdirSync(attachmentsDir), 1);

    const projections = yield* ProjectionStore.ProjectionStoreV2;
    // Archived, it stays. Deleted, its file is named for removal and its rows go.
    yield* sql`UPDATE orchestration_v2_projection_threads SET archived_at = ${AT}`;
    yield* contents.sweep(threadId);
    assert.lengthOf(yield* rows, 1);
    assert.lengthOf(yield* projections.getThreadAttachmentIds(threadId), 1);
    yield* save([kept], AT);
    const maintenance = yield* ProjectionMaintenance.ProjectionMaintenanceV2;
    yield* maintenance.purgeDeletedThread(threadId);
    assert.isEmpty(yield* rows);
  }).pipe(Effect.scoped, Effect.provide(layer)),
);

it.effect("keeps a review's pictures in order, also when its thread settles or answers", () =>
  Effect.gen(function* () {
    const { sql, contents, folder, attachmentsDir, save } = yield* setUp;
    const shot = (name: string) => {
      NodeFS.writeFileSync(NodePath.join(folder, name), PNG);
      return { path: NodePath.join(folder, name), alt: name };
    };
    const review = { text: "Orders show the right day", body: "It was wrong.", story: "orders" };
    const first = yield* contents.prepare(threadId, [
      {
        ...review,
        media: [shot("before.png"), { path: "/nowhere.png", alt: "?" }, shot("after.png")],
      },
    ]);
    assert.lengthOf(first.notes, 1);
    assert.include(first.notes[0], "/nowhere.png");
    const mine = first.updates.map((update) => ({ ...update, review: true as const }));
    /** A thread that is no bot, and finished. */
    const plain = (change = {}) => sql`
      UPDATE orchestration_v2_projection_threads SET payload_json = json_patch(
        json_remove(payload_json, '$.botId'),
        ${JSON.stringify({ settledOverride: "settled", ...change })}) WHERE thread_id = ${threadId}`;
    yield* save([{ text: "From when it was a bot", id: "old" }, ...mine]);
    yield* plain();

    const index = yield* makeForkInboxIndex;
    const source = `thread:${threadId}`;
    const listed = (yield* index.list()).updates;
    assert.deepEqual(
      listed.map(({ text, botId, detail }) => ({ text, botId, detail })),
      [{ text: review.text, botId: source, detail: "media" }],
    );
    assert.isNull((yield* index.item({ threadId, key: "update:old" })).item);
    assert.notProperty(yield* index.item({ threadId, key: "update:old" }), "update");
    const opened = Effect.map(index.item({ threadId, key: "update:orders" }), ({ update }) =>
      update?.media?.map(({ alt }) => alt),
    );
    assert.deepEqual(yield* opened, ["before.png", "after.png"]);

    // The user asks, and the answer is the same review in other words.
    const talk = { id: "update:orders", messages: [], awaiting: "words" };
    yield* plain({ botReport: { updates: [{ ...mine[0], at: AT, talk }] } });
    const answer = yield* contents.prepare(threadId, [
      { ...review, body: "Last month is as it was." },
    ]);
    yield* save(answer.updates.map((update) => ({ ...update, review: true as const })));
    yield* plain();
    yield* sql`UPDATE fork_update_contents SET saved_at = '1960-01-01T00:00:00.000Z'`;
    yield* contents.sweep(threadId);
    assert.lengthOf(yield* rows, 1);
    assert.deepEqual(yield* opened, ["before.png", "after.png"]);
    assert.lengthOf(NodeFS.readdirSync(attachmentsDir), 2);

    // Read and gone, its pictures go with it.
    yield* save([]);
    yield* contents.sweep(threadId);
    assert.isEmpty(NodeFS.readdirSync(attachmentsDir));
  }).pipe(Effect.scoped, Effect.provide(layer)),
);
