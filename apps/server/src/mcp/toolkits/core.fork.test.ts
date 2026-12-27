import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";

import * as McpToolkitSupport from "../../../testkit/McpToolkitSupport.ts";
import { makeRun, runEvent, threadCreatedEvent } from "../../../testkit/PersistenceFixtures.ts";
import * as AssetSigner from "../../assets/AssetSigner.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as ThreadManagement from "../../orchestration-v2/ThreadManagementService.ts";
import * as ThreadSearch from "../../orchestration-v2/ThreadSearch.ts";
import * as DocumentText from "../../provider/DocumentText.ts";
import * as McpHttpServer from "../McpHttpServer.ts";
import * as McpInvocationContext from "../McpInvocationContext.ts";
import * as McpToolAccessTestkit from "../McpToolAccess.testkit.ts";

const environmentId = EnvironmentId.make("mcp-core-environment");
const threadId = ThreadId.make("mcp-core-thread");

const scope: McpInvocationContext.McpInvocationScope = {
  environmentId,
  requestNamespace: "mcp-core-session",
  thread: {
    threadId,
    providerSessionId: "mcp-core-session",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  issuedAt: 0,
  capabilities: new Set(["orchestration"]),
};

const clientScope = (
  access: McpInvocationContext.McpClientCaller["access"],
  sessionId = "session-1",
): McpInvocationContext.McpInvocationScope => ({
  environmentId,
  requestNamespace: `client:${sessionId}`,
  thread: undefined,
  client: { sessionId, label: "Claude Code", access },
  issuedAt: 0,
  capabilities: new Set(["orchestration", "worktree", "pull-requests", "issues"]),
});

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "mcp-core", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-core", version: "1" },
  },
  getClient: Effect.die("unused"),
});

const layerCoreSupport = (
  options: {
    readonly prefix?: string;
    readonly wrapThreads?: (
      real: ThreadManagement.ThreadManagementService["Service"],
    ) => Partial<ThreadManagement.ThreadManagementService["Service"]>;
  } = {},
) => {
  const base = McpToolkitSupport.makeMcpTestBaseLayer({
    prefix: options.prefix ?? "t3-mcp-core-",
    name: "mcp-core",
    environmentDescriptor: {
      environmentId,
      label: "Test",
      platform: { os: "linux", arch: "x64" },
      serverVersion: "0.0.0",
      capabilities: { repositoryIdentity: false },
    },
  });
  const seeded = Layer.effectDiscard(
    Effect.gen(function* () {
      const events = yield* EventSink.EventSinkV2;
      const runId = RunId.make("run:mcp-test");
      const shell = McpToolAccessTestkit.liveThreadShell(threadId, { activeRunId: runId });
      const run = makeRun(threadId, runId, shell.createdAt, {
        modelSelection: shell.modelSelection,
        userMessageId: MessageId.make("msg:core:0"),
        status: "running",
        startedAt: null,
      });
      yield* events.write({
        events: [
          threadCreatedEvent(
            "seed:core:thread:0",
            McpToolAccessTestkit.idleThreadProjection(shell).thread,
          ),
          runEvent("seed:core:run:0", "run.created", run),
        ],
      });
    }),
  ).pipe(Layer.provideMerge(base));
  const layerThreads = Layer.effect(
    ThreadManagement.ThreadManagementService,
    Effect.map(ThreadManagement.ThreadManagementService, (real) => ({
      ...real,
      ...options.wrapThreads?.(real),
    })),
  ).pipe(Layer.provide(seeded));
  return Layer.mergeAll(
    seeded,
    layerThreads,
    DocumentText.layer.pipe(Layer.provide(seeded)),
    FetchHttpClient.layer,
  );
};

const layerThreadServer = (options: Parameters<typeof layerCoreSupport>[0] = {}) =>
  McpHttpServer.layerThreadToolkit.pipe(
    Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
    Layer.provide(layerCoreSupport(options)),
  );

it.effect("rejects an unknown thread target instead of changing the calling thread", () => {
  const dispatched: Array<unknown> = [];
  const calls = [
    {
      name: "t3_thread_transfer",
      arguments: {
        action: "merge_back",
        threadIds: ["other-thread"],
        targetThreadId: "target-thread",
      },
    },
    {
      name: "t3_queue",
      arguments: { action: "cancel", threadIds: ["other-thread"], queuedRunId: "run-1" },
    },
    {
      name: "t3_thread_configure",
      arguments: {
        threadIds: ["other-thread"],
        modelSelection: { instanceId: "codex", model: "gpt" },
      },
    },
    // A misplaced key inside an argument is named too, where it was once dropped without a word.
    {
      name: "t3_thread_configure",
      arguments: {
        modelSelection: { instanceId: "codex", model: "gpt", threadIds: ["other-thread"] },
      },
    },
    {
      name: "t3_thread_transfer",
      arguments: {
        action: "fork",
        sourcePoint: { type: "latest_stable", threadIds: ["other-thread"] },
      },
    },
  ] as const;
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    for (const call of calls) {
      const outcome = yield* server
        .callTool(call)
        .pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
          Effect.provideService(McpSchema.McpServerClient, client),
          Effect.result,
        );
      expect(outcome, call.name).toMatchObject({
        _tag: "Failure",
        failure: { message: expect.stringMatching(/Unknown argument "threadIds"|\["threadIds"\]/) },
      });
    }
    expect(dispatched).toEqual([]);
  }).pipe(
    Effect.provide(
      layerThreadServer({
        wrapThreads: (real) => ({
          dispatch: (command) =>
            Effect.sync(() => {
              dispatched.push(command);
            }).pipe(Effect.andThen(real.dispatch(command))),
        }),
      }),
    ),
  );
});

it.effect("search names the calling thread, so an agent can tell its own match apart", () => {
  const layerSupport = layerCoreSupport();
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const search = (invocation: McpInvocationContext.McpInvocationScope, within: object = {}) =>
      server
        .callTool({ name: "t3_thread_search", arguments: { query: "release notes", ...within } })
        .pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, invocation),
          Effect.provideService(McpSchema.McpServerClient, client),
        );

    const fromThread = yield* search(scope);
    expect(fromThread.structuredContent).toMatchObject({
      currentThreadId: threadId,
      matches: [
        { threadId },
        { threadId: "earlier-thread" },
        // fork: fleet-search. A picker answer keeps its author and time on the wire.
        { source: "picker", author: "user", messageCreatedAt: "2026-11-27T00:09:00.000Z" },
      ],
    });

    const fromClient = yield* search(clientScope("auto"));
    expect(fromClient.structuredContent).toMatchObject({ currentThreadId: null });

    // fork: fleet-search. One thread is searched wherever it is, not only in the caller's project.
    const inThread = yield* search(scope, { threadId: "thread-of-another-project" });
    expect(inThread.structuredContent).toMatchObject({
      matches: [{ threadId: "thread-of-another-project", projectId: "project:elsewhere" }],
    });
  }).pipe(
    Effect.provide(
      McpHttpServer.layerThreadToolkit.pipe(
        Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
        Layer.provide(
          Layer.effect(
            ThreadSearch.ThreadSearch,
            Effect.map(ThreadSearch.ThreadSearch, (real) =>
              ThreadSearch.ThreadSearch.of({
                ...real,
                searchThreads: (input) =>
                  Effect.succeed({
                    matches: input.threadId
                      ? [
                          {
                            threadId: input.threadId,
                            projectId: ProjectId.make("project:elsewhere"),
                            title: "Release notes",
                            source: "title" as const,
                            snippet: "",
                            messageCreatedAt: null,
                          },
                        ].filter(({ projectId }) => (input.projectId ?? projectId) === projectId)
                      : [
                          ...[threadId, ThreadId.make("earlier-thread")].map((id) => ({
                            threadId: id,
                            projectId: ProjectId.make("project:mcp-test"),
                            title: "Release notes",
                            source: "title" as const,
                            snippet: "",
                            messageCreatedAt: null,
                          })),
                          // fork: fleet-search
                          {
                            threadId: ThreadId.make("picker-thread"),
                            projectId: ProjectId.make("project:mcp-test"),
                            title: "Release bot",
                            source: "picker" as const,
                            author: "user" as const,
                            snippet: "Ship the release notes? Yes",
                            messageCreatedAt: "2026-11-27T00:09:00.000Z",
                          },
                        ],
                  }),
              }),
            ),
          ).pipe(Layer.provide(layerSupport)),
        ),
        Layer.provide(layerSupport),
      ),
    ),
  );
});

it.effect("rejects an unknown attachment target instead of sending to the calling thread", () => {
  const read: Array<string> = [];
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const outcome = yield* server
      .callTool({
        name: "t3_thread_send_attachments",
        arguments: {
          threadIds: ["other-thread"],
          attachments: [
            {
              type: "image",
              id: "owned-image",
              name: "shot.png",
              mimeType: "image/png",
              sizeBytes: 4,
            },
          ],
        },
      })
      .pipe(
        Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
        Effect.provideService(McpSchema.McpServerClient, client),
        Effect.result,
      );
    expect(read).toEqual([]);
    expect(outcome).toMatchObject({
      _tag: "Failure",
      failure: { message: expect.stringContaining('Unknown argument "threadIds"') },
    });
  }).pipe(
    Effect.provide(
      McpHttpServer.layerAttachmentToolkit.pipe(
        Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
        Layer.provide(AssetSigner.layer),
        Layer.provide(
          layerCoreSupport({
            prefix: "t3-mcp-attachment-target-",
            wrapThreads: (real) => ({
              getProjectThreadRecords: (input, fields, filter) =>
                Effect.sync(() => {
                  read.push(input.threadId);
                }).pipe(Effect.andThen(real.getProjectThreadRecords(input, fields, filter))),
            }),
          }),
        ),
      ),
    ),
  );
});
