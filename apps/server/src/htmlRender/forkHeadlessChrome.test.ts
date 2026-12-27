import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { captureHtmlScreenshot, measureHtmlRender } from "./headlessChrome.ts";

interface FakeChromeOptions {
  readonly emitDialogOnNavigate?: boolean;
  readonly hangCloseTarget?: boolean;
}

function fakeChromeSpawner(options: FakeChromeOptions) {
  const received: Array<{ readonly method: string; readonly params?: Record<string, unknown> }> =
    [];
  const encoder = new TextEncoder();

  const spawner = ChildProcessSpawner.make((command) =>
    Effect.gen(function* () {
      const incoming = yield* Queue.unbounded<Uint8Array, Cause.Done>();
      const exited = yield* Deferred.make<ChildProcessSpawner.ExitCode>();
      const push = (payload: unknown) =>
        Queue.offer(incoming, encoder.encode(`${JSON.stringify(payload)}\0`)).pipe(Effect.asVoid);

      const standard = ChildProcess.isStandardCommand(command) ? command : null;
      const fd3 = standard?.options.additionalFds?.fd3;
      const outgoing: Stream.Stream<Uint8Array> =
        typeof fd3 === "object" && fd3 !== null && "type" in fd3 && fd3.type === "input"
          ? (fd3.stream as Stream.Stream<Uint8Array>)
          : Stream.empty;

      let partial = "";
      let sessionCounter = 0;
      let waitingForDialogSession: string | null = null;

      const handleMessage = Effect.fnUntraced(function* (raw: string) {
        const msg = JSON.parse(raw) as {
          readonly id?: number;
          readonly method: string;
          readonly sessionId?: string;
          readonly params?: Record<string, unknown>;
        };
        received.push({ method: msg.method, ...(msg.params ? { params: msg.params } : {}) });

        if (msg.method === "Browser.close") {
          yield* Deferred.succeed(exited, ChildProcessSpawner.ExitCode(0));
          yield* Queue.end(incoming);
          return;
        }
        if (msg.method === "Target.createBrowserContext") {
          yield* push({ id: msg.id, result: { browserContextId: "ctx-1" } });
          return;
        }
        if (msg.method === "Target.createTarget") {
          yield* push({ id: msg.id, result: { targetId: `target-${++sessionCounter}` } });
          return;
        }
        if (msg.method === "Target.attachToTarget") {
          yield* push({ id: msg.id, result: { sessionId: `session-${sessionCounter}` } });
          return;
        }
        if (msg.method === "Target.closeTarget") {
          if (!options.hangCloseTarget) yield* push({ id: msg.id, result: {} });
          return;
        }
        if (msg.method === "Page.navigate") {
          yield* push({ id: msg.id, result: {} });
          if (options.emitDialogOnNavigate && msg.sessionId) {
            waitingForDialogSession = msg.sessionId;
            yield* push({
              method: "Page.javascriptDialogOpening",
              sessionId: msg.sessionId,
              params: { type: "alert", message: "blocked" },
            });
          } else if (msg.sessionId) {
            yield* push({ method: "Page.loadEventFired", sessionId: msg.sessionId, params: {} });
          }
          return;
        }
        if (msg.method === "Page.handleJavaScriptDialog") {
          yield* push({ id: msg.id, result: {} });
          if (
            msg.params?.accept === false &&
            msg.sessionId &&
            waitingForDialogSession === msg.sessionId
          ) {
            waitingForDialogSession = null;
            yield* push({ method: "Page.loadEventFired", sessionId: msg.sessionId, params: {} });
          }
          return;
        }
        if (msg.method === "Runtime.evaluate") {
          const expression = String(msg.params?.expression ?? "");
          const value = expression.includes("scrollHeight")
            ? 120
            : expression.includes("innerText")
              ? "rendered text"
              : true;
          yield* push({ id: msg.id, result: { result: { value } } });
          return;
        }
        if (msg.method === "Page.captureScreenshot") {
          yield* push({ id: msg.id, result: { data: "fake-png" } });
          return;
        }
        if (msg.id !== undefined) {
          yield* push({ id: msg.id, result: {} });
        }
      });

      yield* outgoing.pipe(
        Stream.decodeText(),
        Stream.runForEach((chunk) => {
          const combined = partial + chunk;
          const parts = combined.split("\0");
          partial = parts.pop() ?? "";
          return Effect.forEach(parts.filter(Boolean), handleMessage, { discard: true });
        }),
        Effect.ignore,
        Effect.forkScoped,
      );

      return ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(4242),
        exitCode: Deferred.await(exited),
        exitStatus: Deferred.await(exited).pipe(
          Effect.map((code) => ({ _tag: "Exited" as const, code })),
        ),
        isRunning: Deferred.isDone(exited).pipe(Effect.map((done) => !done)),
        kill: () =>
          Deferred.succeed(exited, ChildProcessSpawner.ExitCode(0)).pipe(
            Effect.andThen(Queue.end(incoming)),
            Effect.asVoid,
          ),
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.empty,
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.fromQueue(incoming),
      });
    }),
  );

  const layer = Layer.mergeAll(
    NodeServices.layer,
    Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
  );
  return { layer, received };
}

describe("headlessChrome fork reliability", () => {
  it.live("dismisses Page.javascriptDialogOpening so alert() does not hang capture", () => {
    const fake = fakeChromeSpawner({ emitDialogOnNavigate: true });
    return Effect.gen(function* () {
      const result = yield* captureHtmlScreenshot({
        executable: "/fake/chrome",
        noSandbox: true,
        html: "<script>alert('hi')</script><p>ok</p>",
        width: 800,
        urlFragment: "",
        appearance: "dark",
      });
      expect(result.png).toBe("fake-png");
      expect(result.contentHeight).toBe(120);
      expect(
        fake.received.some(
          (msg) => msg.method === "Page.handleJavaScriptDialog" && msg.params?.accept === false,
        ),
      ).toBe(true);
    }).pipe(Effect.provide(fake.layer));
  });

  it.live("bounds Target.closeTarget so a frozen browser cannot hold measureHtmlRender", () => {
    const fake = fakeChromeSpawner({ hangCloseTarget: true });
    return Effect.gen(function* () {
      const heights = new Map<number, number>();
      const text = yield* measureHtmlRender({
        executable: "/fake/chrome",
        noSandbox: true,
        html: "<p>hello</p>",
        widths: [800],
        onHeight: (width, height) => heights.set(width, height),
        urlFragment: "",
      });
      expect(heights.get(800)).toBe(120);
      expect(text).toBe("");
      expect(fake.received.some((msg) => msg.method === "Target.closeTarget")).toBe(true);
    }).pipe(Effect.provide(fake.layer));
  });
});
