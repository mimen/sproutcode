import { ForkCommaDraftError } from "@t3tools/contracts/forkCommaDrafts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as CommaDrafts from "../forkCommaDrafts/CommaDrafts.ts";

/** fork: comma-drafts. Sends or withdraws a draft from an agent's thread. Without its layer, it refuses. */
export class ForkDraftSender extends Context.Reference<
  Pick<CommaDrafts.CommaDrafts["Service"], "sendOnGoAhead" | "withdrawDraft">
>("t3/mcp/ForkDraftSender", {
  defaultValue: () => ({
    sendOnGoAhead: () =>
      Effect.fail(
        new ForkCommaDraftError({ reason: "not_told", detail: "This server cannot send drafts." }),
      ),
    withdrawDraft: () =>
      Effect.fail(
        new ForkCommaDraftError({
          reason: "comma_failed",
          detail: "This server cannot withdraw drafts.",
        }),
      ),
  }),
}) {}

export const layer = Layer.effect(ForkDraftSender, CommaDrafts.CommaDrafts);
