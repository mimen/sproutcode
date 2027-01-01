import { ForkCommaDraftError } from "@t3tools/contracts/forkCommaDrafts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as CommaDrafts from "../forkCommaDrafts/CommaDrafts.ts";

/** fork: comma-drafts. Sends a draft on the user's typed words. Without its layer, it sends nothing. */
export class ForkDraftSender extends Context.Reference<
  Pick<CommaDrafts.CommaDrafts["Service"], "sendOnGoAhead">
>("t3/mcp/ForkDraftSender", {
  defaultValue: () => ({
    sendOnGoAhead: () =>
      Effect.fail(
        new ForkCommaDraftError({ reason: "not_told", detail: "This server cannot send drafts." }),
      ),
  }),
}) {}

export const layer = Layer.effect(ForkDraftSender, CommaDrafts.CommaDrafts);
