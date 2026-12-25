import type * as NodeNet from "node:net";
import * as Effect from "effect/Effect";

const MAX_BUFFERED_BYTES = 1_048_576;

/**
 * Applies backpressure when forwarding hub video frames to a slow WebSocket client so the
 * server does not buffer unbounded video in memory. Returns immediately if the socket closes.
 */
export const forkWaitTransportDrain = (transport: NodeNet.Socket): Effect.Effect<void> =>
  Effect.suspend(() => {
    if (
      transport.destroyed ||
      !transport.writable ||
      transport.writableLength < MAX_BUFFERED_BYTES
    ) {
      return Effect.void;
    }
    return Effect.callback<void>((resume) => {
      const done = () => {
        cleanup();
        resume(Effect.void);
      };
      const cleanup = () => {
        transport.off("drain", done);
        transport.off("close", done);
        transport.off("error", done);
      };
      transport.once("drain", done);
      transport.once("close", done);
      transport.once("error", done);
      return Effect.sync(cleanup);
    });
  });
