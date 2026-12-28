// fork: comma-drafts. Reads the Comma credential from 1Password, the way the user's other agent
// secrets are read, and says why when it cannot.
import { ForkCommaDraftError } from "@t3tools/contracts/forkCommaDrafts";
import * as Effect from "effect/Effect";

import type * as ProcessRunner from "../processRunner.ts";
import type { CommaConfig } from "./CommaDrafts.ts";

const OP_ITEM = "op://Sol/Comma T3 Drafts";

const unreadable = (detail: string) =>
  new ForkCommaDraftError({ reason: "not_configured", detail });

/** Never quotes `op`: its output can name accounts and vaults. */
const refusal = (stderr: string) =>
  /too many requests|rate.?limit/i.test(stderr)
    ? unreadable(
        "1Password has reached its request limit, so the Comma key cannot be read until that resets. The draft is still in Comma.",
      )
    : unreadable("1Password would not give out the Comma key.");

export const readCredential = (
  processes: ProcessRunner.ProcessRunner["Service"],
): Effect.Effect<CommaConfig, ForkCommaDraftError> => {
  const read = (field: string) =>
    processes
      .run({ command: "op", args: ["read", `${OP_ITEM}/${field}`], timeout: "20 seconds" })
      .pipe(
        Effect.mapError((error) =>
          unreadable(
            error._tag === "ProcessTimeoutError"
              ? "1Password did not answer in time. Try again."
              : "The 1Password command could not run.",
          ),
        ),
        Effect.flatMap((output) =>
          output.code === 0 && output.stdout.trim() !== ""
            ? Effect.succeed(output.stdout.trim())
            : Effect.fail(refusal(output.stderr)),
        ),
      );
  return Effect.all({ secret: read("credential"), apiOrigin: read("url"), appOrigin: read("app") });
};
