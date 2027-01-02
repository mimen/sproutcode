import * as Effect from "effect/Effect";

import { ForkOpenRequests } from "./forkOpenRequests.ts";

/** fork: inbox. The topics drafts are grouped by. Any is taken: a draft matters more than its column. */

const same = (topic: string) => topic.toLowerCase().replace(/\s+/g, " ").trim();
const SHOWN = 30;

/** The topic as it is written where it is in use. After a new one, `note` names those in use. */
export const settleForkTopic = Effect.fn("ForkMessageTopics.settle")(function* <
  T extends { readonly topic?: string | undefined },
>(input: T) {
  if (!input.topic) return { input, note: "" };
  const open = yield* (yield* ForkOpenRequests).list.pipe(Effect.orElseSucceed(() => []));
  const inUse = [...new Set(open.flatMap((row) => (row.topic ? [row.topic] : [])))].sort();
  const asked = input.topic;
  const known = inUse.find((topic) => same(topic) === same(asked));
  const topic = known ?? asked.replace(/\s+/g, " ").trim();
  return {
    input: { ...input, topic },
    note:
      known === undefined && inUse.length
        ? ` "${topic}" is a new topic. In use: ${inUse.slice(0, SHOWN).join(", ")}. If one of them fits, call this again with it.`
        : "",
  };
});
