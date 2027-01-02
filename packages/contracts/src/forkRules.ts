import * as Schema from "effect/Schema";

import { IsoDateTime, MessageId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

/**
 * Fork: rules. What agents may do without asking, as the user agreed to it. The rules stand in one file
 * in the bots folder. An agent names one with a Markdown link beside what it did, `[Name](rule:r1)`.
 */

/** A plain number, so an id in a public commit says nothing about its rule. */
export const ForkRuleId = TrimmedNonEmptyString.check(Schema.isPattern(/^r[1-9]\d{0,4}$/));
export type ForkRuleId = typeof ForkRuleId.Type;

/** `stopped`: by the user, from a chip. `ended`: by the file. Open, as a newer server can know more. */
const RuleState = TrimmedNonEmptyString;

/** All a chip needs. */
export const ForkRuleRow = Schema.Struct({
  id: ForkRuleId,
  name: TrimmedNonEmptyString,
  state: RuleState,
});
export type ForkRuleRow = typeof ForkRuleRow.Type;
export const ForkRulesList = Schema.Struct({ rules: Schema.Array(ForkRuleRow) });
export type ForkRulesList = typeof ForkRulesList.Type;

/** One act under a rule, however often it was told of. */
export const ForkRuleUse = Schema.Struct({
  key: TrimmedNonEmptyString,
  threadId: ThreadId,
  /** The reply that named it. Absent where only an update did. */
  messageId: Schema.optional(MessageId),
  /** Words of that reply, to go to the place, or the headline of the update. */
  passage: TrimmedNonEmptyString,
  at: IsoDateTime,
  /** The thread that acted, and its bot if it is one. */
  by: TrimmedNonEmptyString,
  botId: Schema.optional(TrimmedNonEmptyString),
  /** What it was for. Without it, nobody can tell an act from a mention. */
  about: Schema.optional(Schema.Struct({ url: Schema.String, label: TrimmedNonEmptyString })),
  /** GitHub says so. Otherwise there is only the agent's word. */
  landed: Schema.optional(Schema.Literal(true)),
});
export type ForkRuleUse = typeof ForkRuleUse.Type;

export const ForkRuleText = Schema.Struct({
  name: TrimmedNonEmptyString,
  words: TrimmedNonEmptyString,
  limits: Schema.Array(TrimmedNonEmptyString),
});
/** How many uses a rule opens with. */
export const FORK_RULE_USES_SHOWN = 3;
export const ForkRuleDetail = Schema.Struct({
  id: ForkRuleId,
  ...ForkRuleText.fields,
  state: RuleState,
  since: Schema.optional(TrimmedNonEmptyString),
  /** The user's own words when they agreed to it. */
  answer: Schema.optional(TrimmedNonEmptyString),
  /** Ids of the bots it is for. Absent where it is for every agent. */
  followers: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
  /** When it was stopped or ended. */
  endedAt: Schema.optional(TrimmedNonEmptyString),
  /** How it read when the message that was pressed named it, where that differs. */
  before: Schema.optional(ForkRuleText),
  /** Newest first. */
  uses: Schema.Array(ForkRuleUse),
  useCount: Schema.Int,
});
export type ForkRuleDetail = typeof ForkRuleDetail.Type;

export const ForkRuleReadInput = Schema.Struct({
  ruleId: ForkRuleId,
  /** The message whose chip was pressed. */
  messageId: Schema.optional(MessageId),
  /** How many uses to give. */
  uses: Schema.optional(Schema.Int),
});
export type ForkRuleReadInput = typeof ForkRuleReadInput.Type;

/** Stops it on this machine at once. Taking that back works only for a moment after. */
export const ForkRuleStopInput = Schema.Struct({ ruleId: ForkRuleId, stopped: Schema.Boolean });
export type ForkRuleStopInput = typeof ForkRuleStopInput.Type;

export class ForkRuleError extends Schema.TaggedError<ForkRuleError>()("ForkRuleError", {
  /** `unknown`, `too_late` to take a stop back, or `failed`. */
  reason: TrimmedNonEmptyString,
}) {
  override get message(): string {
    return `The rule could not be used: ${this.reason}.`;
  }
}
