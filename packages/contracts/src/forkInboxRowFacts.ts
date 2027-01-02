import * as Schema from "effect/Schema";

import { NonNegativeInt, PositiveInt } from "./baseSchemas.ts";

/**
 * Fork: what a line of the Inbox shows of a payment, a pull request and the rest, so no row has to
 * open its request. Where money goes stays with the opened request. Kept open and optional: one row
 * an app cannot read would take its whole list away.
 */
export const ForkInboxRowFacts = {
  payment: Schema.optional(
    Schema.Struct({
      payee: Schema.String,
      amount: Schema.String,
      currency: Schema.String,
      for: Schema.String,
      method: Schema.String,
      /** `new` or `changed`, or absent where they were paid this way before. */
      details: Schema.optional(Schema.String),
    }),
  ),
  /** What a money question is about, as `forkAmountParts` reads it. */
  amount: Schema.optional(Schema.String),
  /** The checks are not here: every client already follows them with the thread. */
  pullRequest: Schema.optional(
    Schema.Struct({
      repository: Schema.String,
      number: PositiveInt,
      host: Schema.optional(Schema.String),
    }),
  ),
  media: Schema.optional(
    Schema.Struct({
      /** What all its pieces are: `picture`, `video` or `page`. Absent for a mix. */
      kind: Schema.optional(Schema.String),
      count: PositiveInt,
      /** Of a single video. */
      seconds: Schema.optional(NonNegativeInt),
      /** The first picture that is small enough to load for a row. */
      preview: Schema.optional(
        Schema.Struct({
          attachmentId: Schema.String,
          name: Schema.optional(Schema.String),
          mimeType: Schema.String,
        }),
      ),
    }),
  ),
  /** The one time it is about, or how many were offered. */
  event: Schema.optional(
    Schema.Struct({
      /** A wall time in `timeZone`, or a day alone. */
      start: Schema.optional(Schema.String),
      minutes: Schema.optional(PositiveInt),
      timeZone: Schema.optional(Schema.String),
      offers: Schema.optional(PositiveInt),
    }),
  ),
  /** Whose sign-in or key it asks for: a provider, or the service on a secure card. */
  service: Schema.optional(Schema.String),
};
const Facts = Schema.Struct(ForkInboxRowFacts);
export type ForkInboxRowFacts = typeof Facts.Type;

/** A row's picture is 60 points wide, and the Inbox is often opened on a phone away from home. */
export const FORK_ROW_PREVIEW_BYTES = 500_000;
