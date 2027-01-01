import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotHandoff } from "@t3tools/contracts/forkBotHandoff";
import { ForkBotReport } from "@t3tools/contracts/forkBots";
import {
  type ForkBotUpdateInput,
  type ForkBotUpdateSent,
  forkPaymentLine,
  forkUpdateBody,
  type ForkUpdateContent,
  forkUpdateContentIds,
  type ForkUpdateDetail,
  forkUpdateId,
} from "@t3tools/contracts/forkUpdates";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { removeAttachmentFiles, resolveAttachmentPathById } from "../attachmentStore.ts";
import * as ServerConfig from "../config.ts";
import * as ForkBots from "./ForkBots.ts";
import {
  decodeForkUpdateContent,
  readForkUpdateContents,
  writeForkUpdateContent,
} from "./forkUpdateContentsTable.ts";
import { copyForkUpdateFile } from "./forkUpdateFiles.ts";

/** A row this young may belong to a report still on its way. */
const UNUSED_AFTER = { hours: 1 };

const decodeReport = Schema.decodeUnknownOption(Schema.fromJsonString(ForkBotReport));

/** What a bot sent, ready for its report, and what it should know of any part that was left out. */
interface Prepared {
  readonly updates: readonly ForkBotUpdateSent[];
  readonly notes: readonly string[];
}

const bare = ({ body: _body, detail: _detail, media: _media, ...sent }: ForkBotUpdateInput) => sent;

export class ForkUpdateContents extends Context.Reference<{
  readonly prepare: (
    threadId: ThreadId,
    updates: readonly ForkBotUpdateInput[],
  ) => Effect.Effect<Prepared>;
  /** Takes in what moved here with a thread. An update without it still has its headline. */
  readonly receive: (
    threadId: ThreadId,
    contents: ForkBotHandoff["updateContents"],
  ) => Effect.Effect<void>;
  /** Removes the rows and files that the thread's report no longer points at. */
  readonly sweep: (threadId: ThreadId) => Effect.Effect<void>;
}>("t3/orchestration-v2/ForkUpdateContents", {
  defaultValue: () => ({
    prepare: (_threadId, updates) => Effect.succeed({ updates: updates.map(bare), notes: [] }),
    receive: () => Effect.void,
    sweep: () => Effect.void,
  }),
}) {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const bots = yield* ForkBots.ForkBots;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;

  const removeFile = (content: ForkUpdateContent | undefined) => {
    const { detail } = content ?? {};
    const file =
      detail?.type === "file" && detail.attachmentId
        ? resolveAttachmentPathById({
            attachmentsDir: config.attachmentsDir,
            attachmentId: detail.attachmentId,
          })
        : null;
    return file ? removeAttachmentFiles(fileSystem, file) : Effect.void;
  };

  const workspaceRoot = (threadId: ThreadId) =>
    sql<{ readonly root: string | null }>`
      SELECT coalesce(json_extract(t.payload_json, '$.worktreePath'), p.workspace_root) AS root
      FROM orchestration_v2_projection_threads t
      LEFT JOIN projection_projects p ON p.project_id = t.project_id
      WHERE t.thread_id = ${threadId}`.pipe(Effect.map(([row]) => row?.root ?? undefined));

  const detailOf = Effect.fn("ForkUpdateContents.detail")(function* (
    threadId: ThreadId,
    input: NonNullable<ForkBotUpdateInput["detail"]>,
  ) {
    switch (input.type) {
      case "payment": {
        const { lines, ...payment } = input;
        const detail: ForkUpdateDetail = {
          ...payment,
          ...(lines ? { lines: lines.map(forkPaymentLine) } : {}),
        };
        return { detail };
      }
      case "page": {
        const render = yield* bots.findRender(threadId, input.attachmentId);
        if (!render) return { refused: "It is not a page html_render returned in this thread." };
        const { attachmentId, height, heights } = render;
        return {
          detail: {
            type: "page",
            attachmentId,
            height,
            ...(heights ? { heights } : {}),
          } satisfies ForkUpdateDetail,
        };
      }
      case "file":
        return yield* copyForkUpdateFile(threadId, yield* workspaceRoot(threadId), input).pipe(
          Effect.map((detail) => ({ detail })),
          Effect.catchTags({
            ForkUpdateFileRefused: ({ message }) => Effect.succeed({ refused: message }),
          }),
        );
    }
  });

  const prepareOne = Effect.fn("ForkUpdateContents.prepareOne")(function* (
    threadId: ThreadId,
    update: ForkBotUpdateInput,
  ) {
    const id = forkUpdateId(update);
    const sent = { ...bare(update), id };
    const headline = `"${update.text}"`;
    const made: { readonly detail?: ForkUpdateDetail; readonly refused?: string } = update.detail
      ? yield* detailOf(threadId, update.detail)
      : {};
    const notes = made.refused
      ? [`${headline} went out without its ${update.detail!.type}. ${made.refused}`]
      : [];
    const body = update.body && forkUpdateBody(update.body);
    if (!body && !made.detail) return { update: sent, notes };
    const previous = (yield* readForkUpdateContents(sql, threadId, [id])).get(id);
    // Sent again without its file, it keeps the one it had.
    const detail = made.detail ?? previous?.detail;
    yield* writeForkUpdateContent(sql, threadId, id, {
      ...(body ? { body } : {}),
      ...(detail ? { detail } : {}),
    }).pipe(Effect.onError(() => removeFile({ detail: made.detail }).pipe(Effect.ignore)));
    if (made.detail) yield* removeFile(previous).pipe(Effect.ignore);
    return {
      update: { ...sent, content: true as const, ...(detail ? { detail: detail.type } : {}) },
      notes,
    };
  });

  const prepare = Effect.fn("ForkUpdateContents.prepare")(function* (
    threadId: ThreadId,
    updates: readonly ForkBotUpdateInput[],
  ) {
    return yield* Effect.forEach(updates, (update) =>
      prepareOne(threadId, update).pipe(
        Effect.provideService(Path.Path, path),
        Effect.provideService(ServerConfig.ServerConfig, config),
        Effect.catchCause((cause) =>
          Effect.logWarning("inbox: update content not saved", { threadId, cause }).pipe(
            Effect.as({
              update: bare(update),
              notes: [`"${update.text}" went out as a headline only. T3 could not save the rest.`],
            }),
          ),
        ),
      ),
    ).pipe(
      Effect.map((made) => ({
        updates: made.map(({ update }) => update),
        notes: made.flatMap(({ notes }) => notes),
      })),
    );
  });

  const sweep = Effect.fn("ForkUpdateContents.sweep")(
    function* (threadId: ThreadId) {
      const before = DateTime.formatIso(DateTime.subtract(yield* DateTime.now, UNUSED_AFTER));
      const old = yield* sql<{ readonly id: string; readonly content: string }>`
          SELECT update_id AS id, content_json AS content FROM fork_update_contents
          WHERE thread_id = ${threadId} AND saved_at < ${before}`;
      if (!old.length) return;
      const [thread] = yield* sql<{ readonly report: string | null }>`
          SELECT json_extract(payload_json, '$.botReport') AS report
          FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}`;
      const report = decodeReport(thread?.report ?? "null");
      // A report that cannot be read may still point at every one of them.
      if (thread?.report && Option.isNone(report)) return;
      const used = forkUpdateContentIds(Option.getOrNull(report));
      for (const { id, content } of old) {
        if (used.has(id)) continue;
        yield* removeFile(Option.getOrUndefined(decodeForkUpdateContent(content)));
        yield* sql`DELETE FROM fork_update_contents
            WHERE thread_id = ${threadId} AND update_id = ${id} AND saved_at < ${before}`;
      }
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("inbox: update contents not swept", { threadId, cause }),
        ),
      ),
  );

  const receive = Effect.fn("ForkUpdateContents.receive")(
    function* (threadId: ThreadId, contents: ForkBotHandoff["updateContents"]) {
      for (const { id, content } of contents ?? [])
        yield* writeForkUpdateContent(sql, threadId, id, content);
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("inbox: moved update contents not saved", { threadId, cause }),
        ),
      ),
  );

  return ForkUpdateContents.of({ prepare, receive, sweep });
});

export const layer = Layer.effect(ForkUpdateContents, make);
