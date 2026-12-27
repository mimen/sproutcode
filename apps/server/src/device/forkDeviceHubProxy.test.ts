import * as NodeEvents from "node:events";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import { forkWaitTransportDrain } from "./forkDeviceHubProxy.ts";

it.effect(
  "waits for drain when buffered bytes exceed threshold and resolves on drain or close (U7)",
  () =>
    Effect.gen(function* () {
      const socket = Object.assign(new NodeEvents.EventEmitter(), {
        destroyed: false,
        writable: true,
        writableLength: 2_000_000,
      });
      let finished = false;
      const fiber = yield* forkWaitTransportDrain(socket as never).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            finished = true;
          }),
        ),
        Effect.forkChild,
      );
      yield* Effect.yieldNow;
      assert.isFalse(finished);
      socket.writableLength = 0;
      socket.emit("drain");
      yield* Fiber.join(fiber);
      assert.isTrue(finished);
    }),
);
