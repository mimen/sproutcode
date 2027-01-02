import * as Schema from "effect/Schema";

import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

/**
 * Fork: what the user looks at on an Inbox item, as one ordered list of pictures, videos and pages.
 * The same list goes with a review and with a question, and one viewer shows it.
 */

const text = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));

/** A piece as an agent passes it: a file by its path, or a page by what html_render returned. */
const ForkMediaInputPiece = Schema.Struct({
  path: Schema.optional(text(4096)),
  attachmentId: Schema.optional(text(256)),
  alt: text(300),
});
export type ForkMediaInputPiece = typeof ForkMediaInputPiece.Type;
export const ForkMediaInput = Schema.Array(ForkMediaInputPiece).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(20),
);

/** A piece as stored and sent. The type stays open, so an older app passes over a newer one. */
export const ForkMediaPiece = Schema.Struct({
  /** `file` or `page`. */
  type: TrimmedNonEmptyString,
  attachmentId: Schema.optional(TrimmedNonEmptyString),
  name: Schema.optional(Schema.String),
  mimeType: Schema.optional(Schema.String),
  /** What it is, which the viewer shows as its caption. */
  alt: Schema.optional(Schema.String),
  /** How large a file is, so the user can wait for Wi-Fi before a long video. */
  bytes: Schema.optional(NonNegativeInt),
  /** How long a video is. */
  seconds: Schema.optional(NonNegativeInt),
  /** Of a page. */
  height: Schema.optional(Schema.Number),
  heights: Schema.optional(Schema.Array(Schema.Tuple([Schema.Int, Schema.Number]))),
});
export type ForkMediaPiece = typeof ForkMediaPiece.Type;
export const ForkMedia = Schema.Array(ForkMediaPiece);

export type ForkMediaKind = "picture" | "video" | "page";
/** What a viewer shows a piece as, or nothing for one this app does not know. */
export function forkMediaKind(piece: ForkMediaPiece): ForkMediaKind | undefined {
  if (!piece.attachmentId) return undefined;
  if (piece.type === "page") return "page";
  if (piece.type !== "file") return undefined;
  if (piece.mimeType?.startsWith("image/")) return "picture";
  return piece.mimeType?.startsWith("video/") ? "video" : undefined;
}

/** The files of a list that are its own. A page belongs to the tool call that made it. */
export const forkMediaFiles = (media: readonly ForkMediaPiece[] | undefined): readonly string[] =>
  (media ?? []).flatMap(({ type, attachmentId }) =>
    type === "file" && attachmentId ? [attachmentId] : [],
  );
