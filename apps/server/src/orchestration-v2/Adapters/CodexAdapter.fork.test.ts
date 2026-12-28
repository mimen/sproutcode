import { assert, describe, it } from "@effect/vitest";
import { MessageId, ProviderSessionId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { CodexSettings } from "@t3tools/contracts/settings";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as AdapterHarness from "@t3tools/provider-testing/adapterHarness";
import * as Cause from "effect/Cause";
import * as Digest from "effect/crypto/Digest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import * as ProviderReplayHarness from "../../../testkit/ProviderReplayHarness.ts";
import { ServerConfig } from "../../config.ts";
import * as ServerSettings from "../../serverSettings.ts";
import * as CodexSampleUsage from "../../usage/CodexSampleUsage.ts";
import * as CodexAdapter from "./CodexAdapter.ts";
import { CODEX_DEFAULT_INSTANCE_ID } from "./CodexAdapterSupport.ts";
import {
  codexRpcError,
  makeFakeCodexClient,
  type FakeCodexClientOptions,
} from "./CodexFakeClient.ts";

const layerAdapterTest = Layer.merge(AdapterHarness.testLayer(), ServerSettings.layerTest());
const DEFAULT_CODEX_SETTINGS = Schema.decodeSync(CodexSettings)({});

const CODEX_TEST_MODEL_SELECTION = {
  instanceId: CODEX_DEFAULT_INSTANCE_ID,
  model: "gpt-5.4",
} satisfies ModelSelection;

const CODEX_TEST_RUNTIME_POLICY = ProviderAdapter.ProviderAdapterRuntimePolicy.make({
  runtimeMode: "full-access",
  interactionMode: "default",
  cwd: "/workspace",
});

const openCodexHarness = Effect.fn("CodexAdapter.fork.test.openHarness")(function* (
  options: { readonly scenario?: string; readonly client?: FakeCodexClientOptions } = {},
) {
  const scenario = options.scenario ?? "codex-test";
  const fake = yield* makeFakeCodexClient(options.client);
  const serverConfig = yield* ProviderReplayHarness.makeReplayServerConfig(scenario).pipe(
    Effect.orDie,
  );
  const adapter = yield* CodexAdapter.makeCodexAdapter({
    instanceId: CODEX_DEFAULT_INSTANCE_ID,
    settings: DEFAULT_CODEX_SETTINGS,
    environment: {},
    clientFactory: { open: () => Effect.succeed(fake.client) },
    digest: yield* Digest.Digest,
    fileSystem: yield* FileSystem.FileSystem,
    idAllocator: yield* IdAllocator.IdAllocatorV2,
    serverConfig,
    sampleUsage: yield* CodexSampleUsage.CodexSampleUsage.pipe(
      Effect.provide(CodexSampleUsage.layer),
      Effect.provideService(ServerConfig, serverConfig),
    ),
    continuationRequests: { offer: () => Effect.void },
    watchCommandStops: () => Effect.void,
  });
  const harness = yield* AdapterHarness.open(adapter, {
    threadId: ThreadId.make(`thread-${scenario}`),
    providerSessionId: ProviderSessionId.make(`provider-session-${scenario}`),
    modelSelection: CODEX_TEST_MODEL_SELECTION,
    runtimePolicy: CODEX_TEST_RUNTIME_POLICY,
    promptSuggestions: Effect.succeed(false),
    backgroundCompaction: Effect.succeed(false),
  });
  const thread = yield* harness.ensureThread({
    threadId: harness.defaultThreadId,
    modelSelection: CODEX_TEST_MODEL_SELECTION,
    runtimePolicy: CODEX_TEST_RUNTIME_POLICY,
  });
  return { harness, thread, controller: fake.controller };
});

describe("CodexAdapter session lifecycle & initialize", () => {
  const failedOnDeadline = (exit: Exit.Exit<unknown, unknown>): boolean => {
    if (!Exit.isFailure(exit)) return false;
    let error: unknown = Cause.squash(exit.cause);
    while (Predicate.hasProperty(error, "cause")) {
      if (Predicate.isTagged(error, "CodexAppServerUnresponsiveError")) return true;
      error = error.cause;
    }
    return Predicate.isTagged(error, "CodexAppServerUnresponsiveError");
  };

  it.effect.each(["turn/steer", "thread/compact/start"] as const)(
    "fails %s when the shared app-server never answers (F2)",
    (hungMethod) =>
      Effect.gen(function* () {
        const sent = yield* Deferred.make<void>();
        const { thread, harness } = yield* openCodexHarness({
          scenario: `unanswered-${hungMethod}`,
          client: {
            onRequest: (method, _params, _ctrl, fallback) => {
              if (method === hungMethod) {
                return Deferred.succeed(sent, undefined).pipe(Effect.andThen(Effect.never));
              }
              return fallback();
            },
          },
        });
        if (hungMethod === "turn/steer") {
          const turn = yield* thread.startTurn("Work.");
          yield* turn.awaitStarted();
          const outcome = yield* turn
            .steer("Follow up.")
            .pipe(
              Effect.exit,
              Effect.timeoutOption("5 minutes"),
              Effect.forkChild({ startImmediately: true }),
            );
          yield* Deferred.await(sent);
          yield* TestClock.adjust("5 minutes");
          const settled = yield* Fiber.join(outcome);
          assert.isTrue(Option.isSome(settled) && failedOnDeadline(settled.value));
          assert.isTrue(Exit.isFailure(yield* harness.awaitStreamExit()));
        } else {
          const outcome = yield* thread
            .compact()
            .pipe(
              Effect.exit,
              Effect.timeoutOption("5 minutes"),
              Effect.forkChild({ startImmediately: true }),
            );
          yield* Deferred.await(sent);
          yield* TestClock.adjust("5 minutes");
          const settled = yield* Fiber.join(outcome);
          assert.isTrue(Option.isSome(settled) && failedOnDeadline(settled.value));
          assert.isTrue(Exit.isFailure(yield* harness.awaitStreamExit()));
        }
      }).pipe(Effect.scoped, Effect.provide(layerAdapterTest)),
  );
});

describe("CodexAdapter model, approvals, MCP & steering", () => {
  it.effect(
    "leaves a rejected user steer pending so orchestration can recover it on a failed turn (F1)",
    () =>
      Effect.gen(function* () {
        const steerMessageId = MessageId.make("msg-rejected-user-steer-f1");
        const release = yield* Deferred.make<void>();
        const { thread, harness } = yield* openCodexHarness({
          scenario: "rejected-user-steer-f1",
          client: {
            onTurnStart: ({ threadId, turnId, controller }) =>
              Deferred.await(release).pipe(
                Effect.andThen(
                  controller.completeTurn({
                    threadId,
                    turnId,
                    status: "failed",
                    error: {
                      message: "rate limit",
                      codexErrorInfo: null,
                      additionalDetails: null,
                    },
                  }),
                ),
              ),
            onRequest: (method, _params, _ctrl, fallback) => {
              if (method === "turn/steer") {
                return Effect.fail(codexRpcError(method, -32600, "no active turn to steer"));
              }
              return fallback();
            },
          },
        });
        const turn = yield* thread.startTurn("Work.");
        yield* turn.awaitStarted();
        const steered = yield* turn
          .steer("Important follow up.", { messageId: steerMessageId })
          .pipe(Effect.exit);
        assert.isTrue(Exit.isFailure(steered));
        yield* Deferred.succeed(release, undefined);
        assert.equal((yield* turn.awaitTerminal()).status, "failed");
        assert.deepEqual(
          harness.eventsOf("steer.updated").map((event) => ({
            messageId: event.messageId,
            status: event.status,
          })),
          [{ messageId: steerMessageId, status: "pending" }],
        );
      }).pipe(Effect.scoped, Effect.provide(layerAdapterTest)),
  );

  it.effect.each([
    { prompt: "/q", expected: "$q" },
    { prompt: "/squeeze", expected: "$squeeze" },
    { prompt: "/here", expected: "/here" },
    { prompt: "Explain /q and /squeeze", expected: "Explain /q and /squeeze" },
  ])("sends $prompt to Codex as $expected", ({ prompt, expected }) =>
    Effect.gen(function* () {
      const { thread, controller } = yield* openCodexHarness();
      const turn = yield* thread.startTurn(prompt);
      yield* turn.awaitTerminal();
      const start = controller.requests().find((request) => request.method === "turn/start");
      const params = start?.params as { readonly input: ReadonlyArray<{ readonly text?: string }> };
      assert.include(
        params.input.map((item) => item.text),
        expected,
      );
    }).pipe(Effect.scoped, Effect.provide(layerAdapterTest)),
  );
});
