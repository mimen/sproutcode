import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotHandoff } from "@t3tools/contracts/forkBotHandoff";
import { ForkBotReport } from "@t3tools/contracts/forkBots";
import {
  type ForkBotUpdateInput,
  type ForkBotUpdateSent,
  findForkUpdate,
  forkPaymentLine,
  forkUpdateBody,
  type ForkUpdateContent,
  forkUpdateContentIds,
  type ForkUpdateDetail,
  forkUpdateId,
  forkUpdateKey,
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
  forkUpdateFiles,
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

const bare = ({
  body: _body,
  detail: _detail,
  media: _media,
  review,
  ...sent
}: ForkBotUpdateInput) => ({ ...sent, ...(review ? { review: true as const } : {}) });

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

  const removeFiles = (ids: readonly string[]) =>
    Effect.forEach(
      ids,
      (attachmentId) => {
        const file = resolveAttachmentPathById({
          attachmentsDir: config.attachmentsDir,
          attachmentId,
        });
        return file ? removeAttachmentFiles(fileSystem, file) : Effect.void;
      },
      { discard: true },
    );
  const readReport = (threadId: ThreadId) =>
    sql<{ readonly report: string | null }>`
      SELECT json_extract(payload_json, '$.botReport') AS report
      FROM orchestration_v2_projection_threads WHERE thread_id = ${threadId}`.pipe(
      Effect.map(([thread]) => ({
        isMissing: !thread?.report,
        report: decodeReport(thread?.report ?? "null"),
      })),
    );

  /** What the update showed that this one answers the user about, which the answer keeps. */
  const answeredContent = Effect.fn("ForkUpdateContents.answered")(function* (
    threadId: ThreadId,
    { story }: ForkBotUpdateInput,
  ) {
    if (story === undefined) return undefined;
    const report = Option.getOrUndefined((yield* readReport(threadId)).report);
    const asked = findForkUpdate(report, forkUpdateKey({ id: story, story }));
    return asked?.talk?.awaiting
      ? (yield* readForkUpdateContents(sql, threadId, [asked.id])).get(asked.id)
      : undefined;
  });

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
    const shown = yield* Effect.forEach(update.media ?? [], (file) =>
      Effect.map(
        detailOf(threadId, { type: "file", ...file }),
        (one): { readonly detail?: ForkUpdateDetail; readonly note?: string } =>
          "detail" in one
            ? { detail: one.detail }
            : { note: `${headline} went out without ${file.path}. ${one.refused}` },
      ),
    );
    const notes = [
      ...(made.refused
        ? [`${headline} went out without its ${update.detail!.type}. ${made.refused}`]
        : []),
      ...shown.flatMap(({ note }) => note ?? []),
    ];
    const media = shown.flatMap(({ detail }) => detail ?? []);
    const body = update.body && forkUpdateBody(update.body);
    if (!body && !made.detail && !media.length) return { update: sent, notes };
    const previous = (yield* readForkUpdateContents(sql, threadId, [id])).get(id);
    // Sent again without its files it keeps those it had, and so does an answer about it.
    const before = previous ?? (yield* answeredContent(threadId, update));
    const isNew = made.detail !== undefined || media.length > 0;
    const content: ForkUpdateContent = {
      ...(body ? { body } : {}),
      ...(isNew
        ? { ...(made.detail ? { detail: made.detail } : {}), ...(media.length ? { media } : {}) }
        : {
            ...(before?.detail ? { detail: before.detail } : {}),
            ...(before?.media ? { media: before.media } : {}),
          }),
    };
    yield* writeForkUpdateContent(sql, threadId, id, content).pipe(
      Effect.onError(() =>
        (isNew ? removeFiles(forkUpdateFiles(content)) : Effect.void).pipe(Effect.ignore),
      ),
    );
    if (isNew) yield* removeFiles(forkUpdateFiles(previous)).pipe(Effect.ignore);
    const type = content.detail?.type ?? (content.media && "media");
    return {
      update: { ...sent, content: true as const, ...(type ? { detail: type } : {}) },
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
      const { isMissing, report } = yield* readReport(threadId);
      // A report that cannot be read may still point at every one of them.
      if (!isMissing && Option.isNone(report)) return;
      const used = forkUpdateContentIds(Option.getOrNull(report));
      const keptFiles = new Set(
        [...(yield* readForkUpdateContents(sql, threadId, [...used])).values()].flatMap(
          forkUpdateFiles,
        ),
      );
      for (const { id, content } of old) {
        if (used.has(id)) continue;
        // An answer shows the files of the update it is about.
        yield* removeFiles(
          forkUpdateFiles(Option.getOrUndefined(decodeForkUpdateContent(content))).filter(
            (file) => !keptFiles.has(file),
          ),
        );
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
