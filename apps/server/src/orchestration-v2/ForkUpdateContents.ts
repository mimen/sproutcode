import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotHandoff } from "@t3tools/contracts/forkBotHandoff";
import { ForkBotReport } from "@t3tools/contracts/forkBots";
import {
  forkMediaFiles,
  type ForkMediaInputPiece,
  type ForkMediaPiece,
} from "@t3tools/contracts/forkMedia";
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
import { splitForkRules } from "@t3tools/shared/forkRuleLinks";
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
import { recordForkRuleUpdates } from "../forkRules/forkRuleUses.ts";
import {
  decodeForkUpdateContent,
  forkUpdateFiles,
  readForkUpdateContents,
  writeForkUpdateContent,
} from "./forkUpdateContentsTable.ts";
import { copyForkUpdateFile, ForkUpdateFileRefused } from "./forkUpdateFiles.ts";

/** A row this young may belong to a report still on its way. */
const UNUSED_AFTER = { hours: 1 };

/** The files of a question, which keeps them itself. Their row is what a deleted thread goes by. */
const QUESTION = "question:";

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
}: ForkBotUpdateInput) => {
  const { text, rules } = splitForkRules(sent.text);
  return {
    ...sent,
    // A headline that is nothing but the link keeps its name.
    text: text || rules.map(({ name }) => name).join(", "),
    ...(rules.length ? { rules } : {}),
    ...(review ? { review: true as const } : {}),
  };
};

export class ForkUpdateContents extends Context.Reference<{
  readonly prepare: (
    threadId: ThreadId,
    updates: readonly ForkBotUpdateInput[],
  ) => Effect.Effect<Prepared>;
  /** Takes in what goes with a question: all of it or nothing, since the user decides on the whole. */
  readonly takeMedia: (
    threadId: ThreadId,
    media: readonly ForkMediaInputPiece[],
  ) => Effect.Effect<readonly ForkMediaPiece[], ForkUpdateFileRefused>;
  /** Takes in what moved here with a thread. An update without it still has its headline. */
  readonly receive: (
    threadId: ThreadId,
    contents: ForkBotHandoff["updateContents"],
  ) => Effect.Effect<void>;
  /** Removes the rows and files that the thread's report and questions no longer point at. */
  readonly sweep: (threadId: ThreadId) => Effect.Effect<void>;
}>("t3/orchestration-v2/ForkUpdateContents", {
  defaultValue: () => ({
    prepare: (_threadId, updates) => Effect.succeed({ updates: updates.map(bare), notes: [] }),
    takeMedia: () => Effect.succeed([]),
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

  const pageOf = Effect.fn("ForkUpdateContents.page")(function* (threadId: ThreadId, id: string) {
    const render = yield* bots.findRender(threadId, id);
    if (!render) return { refused: "It is not a page html_render returned in this thread." };
    const { attachmentId, height, heights } = render;
    return {
      detail: {
        type: "page",
        attachmentId,
        height,
        ...(heights ? { heights } : {}),
      } satisfies ForkMediaPiece,
    };
  });
  const fileOf = Effect.fn("ForkUpdateContents.file")(function* (
    threadId: ThreadId,
    input: Parameters<typeof copyForkUpdateFile>[2],
  ) {
    return yield* copyForkUpdateFile(threadId, yield* workspaceRoot(threadId), input).pipe(
      Effect.map((detail) => ({ detail })),
      Effect.catchTags({
        ForkUpdateFileRefused: ({ message }) => Effect.succeed({ refused: message }),
      }),
    );
  });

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
      case "page":
        return yield* pageOf(threadId, input.attachmentId);
      case "file":
        return yield* fileOf(threadId, input);
    }
  });

  const pieceOf = Effect.fn("ForkUpdateContents.piece")(function* (
    threadId: ThreadId,
    { path: file, attachmentId, alt }: ForkMediaInputPiece,
  ) {
    if (file !== undefined && attachmentId === undefined)
      return yield* fileOf(threadId, { path: file, alt, isMedia: true });
    if (attachmentId === undefined || file !== undefined)
      return { refused: "Give a path, or for a page the attachmentId html_render returned." };
    const page = yield* pageOf(threadId, attachmentId);
    return "detail" in page ? { detail: { ...page.detail, alt } } : page;
  });

  const takeMedia = Effect.fn("ForkUpdateContents.takeMedia")(function* (
    threadId: ThreadId,
    input: readonly ForkMediaInputPiece[],
  ) {
    const media: ForkMediaPiece[] = [];
    const drop = Effect.suspend(() => removeFiles(forkMediaFiles(media))).pipe(Effect.ignore);
    const failed = (message: string) => new ForkUpdateFileRefused({ message });
    return yield* Effect.gen(function* () {
      for (const one of input) {
        const piece = yield* pieceOf(threadId, one).pipe(
          Effect.provideService(Path.Path, path),
          Effect.provideService(ServerConfig.ServerConfig, config),
        );
        if ("refused" in piece)
          return yield* failed(
            `Nothing was asked. ${one.path ?? `"${one.alt}"`}: ${piece.refused}`,
          );
        media.push(piece.detail);
      }
      const [first] = forkMediaFiles(media);
      if (first) yield* writeForkUpdateContent(sql, threadId, `${QUESTION}${first}`, { media });
      return media;
    }).pipe(
      Effect.onError(() => drop),
      Effect.catchIf(
        (error) => error._tag !== "ForkUpdateFileRefused",
        () => Effect.fail(failed("Nothing was asked. T3 could not save the files. Try again.")),
      ),
    );
  });

  /** Which of these files an open or answered question of the thread still shows. */
  const shownByQuestions = (threadId: ThreadId, files: readonly string[]) =>
    Effect.filter(files, (file) =>
      sql<{ readonly found: number }>`
        SELECT EXISTS (
          SELECT 1 FROM orchestration_v2_projection_turn_items
          WHERE thread_id = ${threadId} AND type = 'user_input_request'
            AND instr(json_extract(payload_json, '$.questions'), ${file}) > 0
        ) AS found`.pipe(Effect.map(([row]) => row?.found !== 0)),
    );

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
        pieceOf(threadId, file),
        (one): { readonly detail?: ForkMediaPiece; readonly note?: string } =>
          "detail" in one
            ? { detail: one.detail }
            : {
                note: `${headline} went out without ${file.path ?? `"${file.alt}"`}. ${one.refused}`,
              },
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
      Effect.tap(() =>
        bots.rules
          ? recordForkRuleUpdates(sql, threadId, updates, bots.rules).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("rules: uses in an update not kept", { threadId, cause }),
              ),
            )
          : Effect.void,
      ),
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
        if (id.startsWith(QUESTION)) {
          const media = Option.getOrUndefined(decodeForkUpdateContent(content));
          if ((yield* shownByQuestions(threadId, forkUpdateFiles(media))).length) continue;
        }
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

  return ForkUpdateContents.of({ prepare, takeMedia, receive, sweep });
});

export const layer = Layer.effect(ForkUpdateContents, make);
