import { expect, it } from "@effect/vitest";
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";

import * as McpToolkitSupport from "../../testkit/McpToolkitSupport.ts";
import { makeRun, runEvent, threadCreatedEvent } from "../../testkit/PersistenceFixtures.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as McpHttpServer from "./McpHttpServer.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import * as McpToolAccessTestkit from "./McpToolAccess.testkit.ts";

const threadId = ThreadId.make("lanterns");
const clientInfo = { name: "test", version: "1.0.0" };
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo,
  initializePayload: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo },
  getClient: Effect.die("unused"),
});

const seedRun = Layer.effectDiscard(
  Effect.gen(function* () {
    const sink = yield* EventSink.EventSinkV2;
    const shell = McpToolAccessTestkit.liveThreadShell(threadId);
    const run = makeRun(threadId, RunId.make("run:lanterns"), shell.createdAt, {
      providerInstanceId: shell.providerInstanceId,
      modelSelection: shell.modelSelection,
      status: "running",
    });
    yield* sink.write({
      events: [
        threadCreatedEvent("seed:thread", McpToolAccessTestkit.idleThreadProjection(shell).thread),
        runEvent("seed:run", "run.created", run),
      ],
    });
  }),
);

it.effect("request_secret posts an open card instead of waiting inside the call", () =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const result = yield* server
      .callTool({ name: "request_secret", arguments: { label: "Printer key", reason: "Labels" } })
      .pipe(
        Effect.provideService(McpSchema.McpServerClient, client),
        Effect.provideService(McpInvocationContext.McpInvocationContext, {
          environmentId: EnvironmentId.make("environment"),
          requestNamespace: "session:lanterns",
          thread: {
            threadId,
            providerSessionId: "session:lanterns",
            providerInstanceId: ProviderInstanceId.make("codex"),
          },
          client: undefined,
          capabilities: new Set(["orchestration" as const]),
          issuedAt: 1,
        }),
      );
    // Only an open card is checked against the live session. The waiting call never asks.
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("requesting session is no longer running");
  }).pipe(
    Effect.provide(
      McpHttpServer.layerOrchestratorToolkit.pipe(
        Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
        Layer.provideMerge(
          seedRun.pipe(
            Layer.provideMerge(
              McpToolkitSupport.makeMcpTestBaseLayer({ prefix: "fork-secret-cards-" }),
            ),
          ),
        ),
      ),
    ),
  ),
);
