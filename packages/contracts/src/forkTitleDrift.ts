import * as Schema from "effect/Schema";

import { CommandId, IsoDateTime, NonNegativeInt, ThreadId } from "./baseSchemas.ts";

/** The last look at whether a thread's title still fits, and the title it looked at. */
export const ForkTitleCheck = Schema.Struct({
  title: Schema.String,
  /** How many messages the user had sent by then. The next look counts from here. */
  userMessages: NonNegativeInt,
  drifted: Schema.Boolean,
  checkedAt: IsoDateTime,
});
export type ForkTitleCheck = typeof ForkTitleCheck.Type;

/** Only the server sends this. */
export const ForkTitleCheckCommand = Schema.Struct({
  type: Schema.Literal("thread.title-check.record"),
  commandId: CommandId,
  threadId: ThreadId,
  check: ForkTitleCheck,
});
export type ForkTitleCheckCommand = typeof ForkTitleCheckCommand.Type;
