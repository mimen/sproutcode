import type { ForkInboxRow } from "@t3tools/contracts/forkInboxList";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { settleForkTopic } from "./forkMessageTopics.ts";
import { ForkOpenRequests } from "./forkOpenRequests.ts";

const open = (...topics: string[]) =>
  Effect.provideService(ForkOpenRequests, {
    list: Effect.succeed(
      topics.map((topic) => ({ topic, thread: "" }) as ForkInboxRow & { thread: string }),
    ),
    related: () => Effect.succeed([]),
    askedAbout: () => Effect.succeed([]),
    followedBy: () => Effect.succeed([]),
  });

it.effect("takes every topic, and names those in use only after a new one", () =>
  Effect.gen(function* () {
    const inUse = open("Spring fair", "Shop", "Shop");
    const known = yield* settleForkTopic({ topic: " spring  FAIR" }).pipe(inUse);
    assert.deepStrictEqual(known, { input: { topic: "Spring fair" }, note: "" });
    const fresh = yield* settleForkTopic({ topic: "Winter  show" }).pipe(inUse);
    assert.deepStrictEqual(fresh, {
      input: { topic: "Winter show" },
      note: ' "Winter show" is a new topic. In use: Shop, Spring fair. If one of them fits, call this again with it.',
    });
    // The very first one has nothing to be measured against.
    assert.strictEqual((yield* settleForkTopic({ topic: "Shop" }).pipe(open())).note, "");
  }),
);
