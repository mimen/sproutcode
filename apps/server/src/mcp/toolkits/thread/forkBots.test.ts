import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  NodeId,
  ProviderSessionId,
  ProviderTurnId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ForkBotsListResult, forkBotReport } from "@t3tools/contracts/forkBots";
import type { ForkInboxFollower } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2RuntimeRequest,
  OrchestrationV2ServerCommand,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Layer from "effect/Layer";
import * as McpSchema from "effect/ai/McpSchema";
import * as McpServer from "effect/ai/McpServer";

import * as ForkBots from "../../../orchestration-v2/ForkBots.ts";
import { ForkDraftSender } from "../../forkDraftSender.ts";
import { ForkOpenRequests } from "../../forkOpenRequests.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ThreadSearch from "../../../orchestration-v2/ThreadSearch.ts";
import * as PeerForwarding from "../../../peer/PeerForwarding.ts";
import * as PeerLinkRequests from "../../../peer/PeerLinkRequests.ts";
import * as PeerLinks from "../../../peer/PeerLinks.ts";
import * as RemoteDelegation from "../../../peer/RemoteDelegation.ts";
import * as ProviderRegistry from "../../../provider/ProviderRegistry.ts";
import * as ForkUpdateContents from "../../../orchestration-v2/ForkUpdateContents.ts";
import { ForkUpdateFileRefused } from "../../../orchestration-v2/forkUpdateFiles.ts";
import * as ScheduledTaskService from "../../../scheduledTasks/ScheduledTaskService.ts";
import * as McpHttpServer from "../../McpHttpServer.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { draftsToHandle } from "./forkInbox.ts";
import * as McpToolAccessTestkit from "../../McpToolAccess.testkit.ts";

const threadId = ThreadId.make("fork-bots-thread");
const scope: McpInvocationContext.McpInvocationScope = {
  environmentId: EnvironmentId.make("fork-bots-environment"),
  requestNamespace: "fork-bots-session",
  thread: {
    threadId,
    providerSessionId: "fork-bots-session",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  issuedAt: 0,
  capabilities: new Set(["orchestration"]),
};
const client = McpSchema.McpServerClient.of({
  clientId: 1,
  protocolVersion: "2025-06-18",
  clientCapabilities: {},
  clientInfo: { name: "fork-bots", version: "1" },
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "fork-bots", version: "1" },
  },
  getClient: Effect.die("unused"),
});

const declaredFailure = (result: McpSchema.CallToolResult) => {
  const text = result.content[0];
  return result.isError === true && text?.type === "text" ? JSON.parse(text.text) : undefined;
};

const bots = (listing: ForkBotsListResult) =>
  Layer.succeed(ForkBots.ForkBots, {
    list: Effect.succeed(listing),
    readBrief: () => Effect.undefined,
    readCharter: Effect.undefined,
    readReports: (id) => Effect.succeed(id === "chief" ? ["Today"] : ["AI plan usage"]),
    todaySources: Effect.succeed({
      rows: [
        {
          key: "request-1",
          itemId: "hold",
          threadId: ThreadId.make("bookings"),
          botId: "bookings",
          type: "question",
          title: "Choose a hold",
          category: "decision",
          createdAt: "1970-01-01T00:00:00Z",
        },
      ],
      threads: new Map([["bookings", "bookings"]]),
    }),
    findRender: (owner, attachmentId) =>
      Effect.succeed(
        owner === threadId && attachmentId === "own-html"
          ? { attachmentId, title: "Usage", height: 900, heights: [[375, 1200]] as const }
          : undefined,
      ),
  });

const withServer = (
  dispatched: Array<OrchestrationV2ServerCommand>,
  botId?: string,
  runtimeRequests: ReadonlyArray<OrchestrationV2RuntimeRequest> = [],
  turnItems: ReadonlyArray<OrchestrationV2TurnItem> = [],
) =>
  McpHttpServer.layerThreadToolkit.pipe(
    Layer.provide(Layer.mock(ThreadSearch.ThreadSearch)({})),
    Layer.provide(Layer.mock(ScheduledTaskService.ScheduledTaskService)({})),
    Layer.provide(Layer.mock(PeerForwarding.PeerForwarding)({})),
    Layer.provide(Layer.mock(PeerLinkRequests.PeerLinkRequests)({})),
    Layer.provide(Layer.mock(PeerLinks.PeerLinks)({})),
    Layer.provide(Layer.mock(RemoteDelegation.RemoteDelegation)({})),
    Layer.provide(Layer.mock(ProviderRegistry.ProviderRegistry)({})),
    Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
    Layer.provide(NodeCrypto.layer),
    Layer.provide(
      Layer.mock(ThreadManagement.ThreadManagementService)({
        // A thread id starting with "bot:" is a bot thread.
        getThreadShell: (id) =>
          Effect.succeed({
            ...McpToolAccessTestkit.liveThreadShell(id),
            ...(id.startsWith("bot:") ? { botId: id.slice(4) } : {}),
          }),
        getProjectThreadRecords: ({ threadId: id }) => {
          const projection = McpToolAccessTestkit.idleThreadProjection(
            McpToolAccessTestkit.liveThreadShell(id),
          );
          const botReport = dispatched.reduce<ReturnType<typeof forkBotReport> | null>(
            (previous, cmd) => {
              if (cmd.type !== "thread.bot.report") return previous;
              return forkBotReport(
                cmd.preserveItems ? { ...cmd, items: previous?.items ?? [] } : cmd,
                DateTime.makeUnsafe(0),
                previous,
              );
            },
            null,
          );
          return Effect.succeed({
            ...projection,
            thread: { ...projection.thread, botId, botReport },
            runtimeRequests: [...projection.runtimeRequests, ...runtimeRequests],
          });
        },
        getThreadRecords: (id) =>
          Effect.succeed({
            ...McpToolAccessTestkit.idleThreadProjection(McpToolAccessTestkit.liveThreadShell(id)),
            turnItems,
          }),
        getTurnItem: () => Effect.succeed({ item: null }),
        dispatch: (command) => {
          dispatched.push(command);
          return Effect.succeed({ sequence: 1 } as never);
        },
      }),
    ),
  );

const organize = (args: Record<string, unknown>, listing: ForkBotsListResult) =>
  Effect.flatMap(McpServer.McpServer, (server) =>
    server.callTool({ name: "t3_thread_organize", arguments: args }),
  ).pipe(
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provide(bots(listing)),
  );

const listing: ForkBotsListResult = {
  directory: "/bots",
  bots: [
    { id: "needs-you", name: "Needs you", path: "/bots/needs-you.md" },
    { id: "inbox", name: "inbox", path: "/bots/inbox.md" },
  ],
};

it.effect("set_bot and clear_bot dispatch thread.bot.set on the calling thread", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const set = yield* organize({ action: "set_bot", botId: "needs-you" }, listing);
    expect(set.isError).toBe(false);
    const cleared = yield* organize({ action: "clear_bot" }, listing);
    expect(cleared.isError).toBe(false);
    expect(dispatched).toMatchObject([
      { type: "thread.bot.set", threadId, botId: "needs-you" },
      { type: "thread.bot.set", threadId, botId: null },
    ]);
  }).pipe(Effect.provide(withServer(dispatched)));
});

it.effect("deprioritize and reprioritize toggle bot priority and reject non-bot threads", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const off = yield* organize({ action: "deprioritize" }, listing);
    expect(off.isError).toBe(false);
    const on = yield* organize({ action: "reprioritize" }, listing);
    expect(on.isError).toBe(false);
    expect(dispatched).toMatchObject([
      { type: "thread.bot.deprioritized.set", threadId, deprioritized: true },
      { type: "thread.bot.deprioritized.set", threadId, deprioritized: false },
    ]);
  }).pipe(Effect.provide(withServer(dispatched, "needs-you")));
});

it.effect("deprioritize rejects a thread that is not a bot", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const refused = yield* organize({ action: "deprioritize" }, listing);
    expect(declaredFailure(refused)).toMatchObject({
      code: "invalid_request",
      message: "Only a bot thread can be deprioritized.",
    });
    expect(dispatched).toEqual([]);
  }).pipe(Effect.provide(withServer(dispatched)));
});

it.effect("set_bot refuses a missing bot file and lists the available ids", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const missing = yield* organize({ action: "set_bot", botId: "gone" }, listing);
    expect(declaredFailure(missing)).toMatchObject({
      code: "invalid_request",
      message: "No bot file gone.md in /bots. Available bots: needs-you, inbox.",
    });
    const noId = yield* organize({ action: "set_bot" }, listing);
    expect(declaredFailure(noId)).toMatchObject({
      message: "set_bot requires botId. Available bots: needs-you, inbox.",
    });
    const off = yield* organize(
      { action: "set_bot", botId: "needs-you" },
      { directory: null, bots: [] },
    );
    expect(declaredFailure(off)).toMatchObject({
      message: expect.stringContaining("No bots directory is set"),
    });
    expect(dispatched).toEqual([]);
  }).pipe(Effect.provide(withServer(dispatched)));
});

it.effect("posts independent decisions in the calling thread without requiring a bot", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    // Codex asks for approval before calling an open-world tool, blocking even the question.
    for (const name of ["t3_ask_user", "t3_list_requests", "t3_update_request"]) {
      expect(
        server.tools.find((entry) => entry.tool.name === name)?.tool.annotations,
      ).toMatchObject({
        openWorldHint: false,
        destructiveHint: false,
      });
    }
    const open = yield* server.callTool({ name: "t3_list_requests", arguments: {} });
    expect(open.structuredContent).toEqual({ requests: [] });
    const result = yield* server.callTool({
      name: "t3_ask_user",
      arguments: {
        questions: [
          { header: "Audio", question: "Which intro?", context: "A is shorter.", options: [] },
          {
            header: "Cover",
            question: "Inspect the print.",
            task: true,
            context: "Check the credits.",
            options: [],
          },
        ],
      },
    });
    expect(result.isError).toBe(false);
    expect(dispatched).toMatchObject([
      {
        type: "fork.inbox.record",
        threadId,
        session: scope.thread?.providerSessionId,
        change: { type: "ask", questions: [{ header: "Audio" }, { task: true }] },
      },
    ]);
    expect(result.structuredContent).toMatchObject({
      requestIds: [expect.any(String), expect.any(String)],
    });
    const update = { requestId: "fork:inbox:example:0", revision: 1, withdrawReason: "Resolved" };
    const closed = yield* server.callTool({ name: "t3_update_request", arguments: update });
    expect(closed.structuredContent).toEqual({ requestId: update.requestId, open: false });
    expect(dispatched[1]).toMatchObject({
      type: "fork.inbox.record",
      threadId,
      session: scope.thread?.providerSessionId,
      change: { type: "update", ...update },
    });
    const retry = (headers: string[]) =>
      server.callTool({
        name: "t3_ask_user",
        arguments: {
          clientRequestId: "mix",
          questions: headers.map((header) => ({
            header,
            question: "Which version?",
            context: "Listen.",
            options: [],
          })),
        },
      });
    const ids = (result: McpSchema.CallToolResult) =>
      (result.structuredContent as { requestIds: string[] }).requestIds;
    const original = ids(yield* retry(["Audio", "Cover", "Audio"]));
    expect(new Set(original).size).toBe(3);
    expect(ids(yield* retry(["Cover", "Audio"]))).toEqual([original[1], original[0]]);
    expect(ids(yield* retry(["Cover"]))).toEqual([original[1]]);
  }).pipe(
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provide(Layer.merge(bots(listing), withServer(dispatched))),
  );
});

it.effect("asks with the files T3 keeps, and once however often it is sent", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  let copies = 0;
  const contents = ForkUpdateContents.ForkUpdateContents.of({
    prepare: () => Effect.succeed({ updates: [], notes: [] }),
    receive: () => Effect.void,
    sweep: () => Effect.void,
    takeMedia: (_threadId, media) =>
      media.some(({ path }) => path?.endsWith(".webm"))
        ? Effect.fail(new ForkUpdateFileRefused({ message: "Send an .mp4." }))
        : Effect.succeed(
            media.map(({ alt }) => ({ type: "file", attachmentId: `copy-${++copies}`, alt })),
          ),
  });
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const call = (name: string, args: object) =>
      server.callTool({ name, arguments: { ...args } as Record<string, unknown> });
    const slides = (...paths: string[]) => ({
      header: "Slides",
      question: "Good to post on Friday?",
      context: "Two pictures, in this order.",
      options: [],
      media: paths.map((path) => ({ path, alt: path })),
    });
    const ask = (question: object) =>
      call("t3_ask_user", { clientRequestId: "friday", questions: [question] });
    const first = yield* ask(slides("/tmp/a.png", "/tmp/b.png"));
    const again = yield* ask(slides("/tmp/a.png", "/tmp/b.png"));
    const other = yield* ask(slides("/tmp/a.png"));
    expect(dispatched[0]).toMatchObject({
      change: { questions: [{ media: [{ attachmentId: "copy-1" }, { attachmentId: "copy-2" }] }] },
    });
    expect(again.structuredContent).toEqual(first.structuredContent);
    expect(dispatched[1]?.commandId).toBe(dispatched[0]?.commandId);
    expect(other.structuredContent).not.toEqual(first.structuredContent);

    const refused = yield* ask(slides("/tmp/a.webm"));
    expect(declaredFailure(refused)).toMatchObject({ message: "Send an .mp4." });
    expect(dispatched).toHaveLength(3);
    yield* call("t3_update_request", {
      requestId: "fork:inbox:example:0",
      revision: 1,
      replacement: slides("/tmp/c.png"),
    });
    expect(dispatched[3]).toMatchObject({
      change: { type: "update", replacement: { media: [{ attachmentId: "copy-6" }] } },
    });
  }).pipe(
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provideService(ForkUpdateContents.ForkUpdateContents, contents),
    Effect.provide(Layer.merge(bots(listing), withServer(dispatched))),
  );
});

it.effect("lets a second question about a pull request wait, and posts it when asked again", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const pullRequest = { repository: "acme/app", number: 12 };
  const first = {
    asker: "PR Review",
    askerGone: false,
    item: {
      threadId: ThreadId.make("reviewer"),
      requestId: RuntimeRequestId.make("fork:inbox:first:0"),
      questions: [
        {
          question: "Ship the referral list?",
          options: [{ label: "Ship it" }, { label: "Not yet" }],
          forkFacts: { pullRequest },
        },
      ],
    },
  };
  /** As the server keeps it: whoever follows stands on the request. */
  const asked = () => {
    let forkFollowers: ReadonlyArray<ForkInboxFollower> = [];
    for (const command of dispatched) {
      if (command.type !== "fork.inbox.act") continue;
      if (command.change.type === "follow") forkFollowers = [command.change.follower];
      if (command.change.type === "followed") forkFollowers = [];
    }
    return [{ ...first, item: { ...first.item, forkFollowers } }] as never;
  };
  const open = ForkOpenRequests.of({
    list: Effect.succeed([]),
    related: () => Effect.succeed([]),
    askedAbout: () => Effect.sync(asked),
    followedBy: () => Effect.sync(asked),
  });
  const question = (text: string, more: object = {}) => ({
    header: "Referral list",
    question: text,
    context: "Every check passes.",
    options: [],
    ...more,
  });
  const wording = question("Which wording should the list use?", {
    pullRequest: { ...pullRequest, repository: "Acme/App", host: "github.com", ships: [] },
  });
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const ask = (...questions: ReadonlyArray<object>) =>
      server
        .callTool({ name: "t3_ask_user", arguments: { questions, clientRequestId: "one" } })
        .pipe(
          Effect.map(
            ({ structuredContent }) =>
              structuredContent as { requestIds: ReadonlyArray<string>; note: string },
          ),
        );
    const posted = () =>
      dispatched.flatMap((command) =>
        command.type === "fork.inbox.record" && command.change.type === "ask"
          ? [command.change.questions.map((one) => one.question)]
          : [],
      );
    const other = question("When should the site open?");
    const both = yield* ask(wording, other);
    expect(both.requestIds).toHaveLength(1);
    expect(both.note).toMatch(/^NOT POSTED: your question about github\.com\/acme\/app#12\./);
    expect(both.note).toContain('"Ship the referral list?" Options: Ship it, Not yet.');
    expect(both.note).toContain("The other questions are posted.");
    expect(posted()).toEqual([["When should the site open?"]]);
    expect(dispatched[0]).toMatchObject({
      threadId: "reviewer",
      change: { type: "follow", follower: { threadId, about: "github.com/acme/app#12" } },
    });
    const listed = yield* server.callTool({ name: "t3_list_requests", arguments: {} });
    expect(listed.structuredContent).toMatchObject({
      waitingFor: [{ thread: "PR Review", question: "Ship the referral list?" }],
    });

    // The same words with the same key: asking again is how an agent says that it is another question.
    const again = yield* ask(wording);
    expect(again.note).toMatch(/^Posted\./);
    expect(posted().at(-1)).toEqual(["Which wording should the list use?"]);
    expect(dispatched.at(-1)).toMatchObject({
      threadId: "reviewer",
      change: { type: "followed", followerId: threadId, now: "gone" },
    });
  }).pipe(
    Effect.provideService(ForkOpenRequests, open),
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provide(withServer(dispatched)),
  );
});

it.effect("lists what other threads ask and shows it here, in order, without any say in it", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const row = (key: string, owner: string, more: object = {}) =>
    ({
      key,
      threadId: ThreadId.make(owner),
      thread: owner,
      type: "question",
      title: key,
      category: "decision",
      createdAt: "1970-01-01T00:00:00Z",
      ...more,
    }) as const;
  const open = ForkOpenRequests.of({
    list: Effect.succeed([
      row("fork:inbox:hold:0", "Spring show"),
      row("comma-draft:one", "Bookings", { type: "draft", category: "review" }),
      row("fork:inbox:mine:0", threadId),
      row("fork:inbox:login:0", "Payouts", { category: "access" }),
    ] as never),
    related: () => Effect.succeed([]),
    askedAbout: () => Effect.succeed([]),
    followedBy: () => Effect.succeed([]),
  });
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const call = (name: string, args: Record<string, unknown>) =>
      server.callTool({ name, arguments: args });
    const listed = yield* call("t3_list_requests", { elsewhere: true });
    expect(listed.structuredContent).toMatchObject({
      requests: [],
      elsewhere: [
        { requestId: "fork:inbox:hold:0", thread: "Spring show", kind: "decision" },
        { requestId: "comma-draft:one", thread: "Bookings", kind: "draft" },
      ],
    });
    const requestIds = ["comma-draft:one", "fork:inbox:hold:0"];
    const shown = yield* call("t3_show_request", { requestIds });
    expect(shown.structuredContent).toEqual({ shown: 2 });
    const gone = yield* call("t3_show_request", { requestIds: [...requestIds, "gone"] });
    expect(declaredFailure(gone)).toMatchObject({
      message: "gone is not open in any thread on this machine. Nothing was shown.",
    });
    expect(dispatched).toMatchObject([
      {
        type: "fork.inbox.act",
        threadId,
        change: {
          type: "show",
          requests: [
            { threadId: "Bookings", requestId: "comma-draft:one" },
            { threadId: "Spring show", requestId: "fork:inbox:hold:0" },
          ],
        },
      },
    ]);
  }).pipe(
    Effect.provideService(ForkOpenRequests, open),
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provide(Layer.merge(bots(listing), withServer(dispatched))),
  );
});

const reportStatus = (args: Record<string, unknown>) =>
  Effect.flatMap(McpServer.McpServer, (server) =>
    server.callTool({ name: "t3_bot_status", arguments: args }),
  ).pipe(
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provide(bots(listing)),
  );

it.effect("takes a question and an item that still carry the retired confirm mark", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const asked = {
    question: "Which mix?",
    context: "Both fit.",
    options: [
      { label: "One", description: "The first." },
      { label: "Two", description: "The second." },
    ],
    confirm: true,
  };
  return Effect.gen(function* () {
    const items = [{ id: "mix", kind: "decide", summary: "Decide the mix", ...asked }];
    expect((yield* reportStatus({ items, status: "One for you" })).isError).toBe(false);
    const ask = yield* McpServer.McpServer.use((server) =>
      server.callTool({
        name: "t3_ask_user",
        arguments: { questions: [{ header: "Mix", ...asked }] },
      }),
    ).pipe(
      Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
      Effect.provideService(McpSchema.McpServerClient, client),
    );
    expect(ask.isError).toBe(false);
    expect(JSON.stringify(dispatched)).not.toContain('"confirm"');
  }).pipe(Effect.provide(withServer(dispatched, "needs-you")));
});

it.effect("t3_bot_status reports the queue as items, with [] when nothing is open", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const items = [
      {
        id: "ARC-1",
        kind: "decide",
        summary: "Approve the queue view",
        due: "2026-12-05",
        question: "Ship the queue view as built?",
        context: "It lists every open item with its bot and due date.",
        options: [
          { label: "Ship it (Recommended)", description: "It covers every item." },
          { label: "Hold", description: "Wait for the mobile view." },
        ],
      },
      {
        id: "ARC-2",
        kind: "do",
        summary: "Reply to the venue",
        context: "Confirm the **Friday** load-in before noon.",
      },
    ];
    const reported = yield* reportStatus({ items, status: "Two for you" });
    expect(reported.isError).toBe(false);
    const listed = yield* McpServer.McpServer.use((server) =>
      server.callTool({ name: "t3_list_requests", arguments: {} }),
    ).pipe(
      Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
      Effect.provideService(McpSchema.McpServerClient, client),
      Effect.provide(bots(listing)),
    );
    expect(JSON.stringify(listed.structuredContent)).not.toContain("quiet");
    expect(listed.structuredContent).toMatchObject({
      requests: [],
      reported: items,
    });
    yield* reportStatus({ status: "Status-only wake" });
    const afterStatusOnly = yield* McpServer.McpServer.use((server) =>
      server.callTool({ name: "t3_list_requests", arguments: {} }),
    ).pipe(
      Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
      Effect.provideService(McpSchema.McpServerClient, client),
      Effect.provide(bots(listing)),
    );
    expect(afterStatusOnly.structuredContent).toMatchObject({
      reported: items,
    });
    yield* reportStatus({ items: [], clearItems: true, status: "Nothing for you" });
    expect(dispatched).toMatchObject([
      {
        type: "thread.bot.report",
        threadId,
        session: scope.thread?.providerSessionId,
        items: [{ ...items[0], quiet: true }, items[1]],
        status: "Two for you",
      },
      {
        type: "thread.bot.report",
        threadId,
        session: scope.thread?.providerSessionId,
        preserveItems: true,
        status: "Status-only wake",
      },
      {
        type: "thread.bot.report",
        threadId,
        session: scope.thread?.providerSessionId,
        items: [],
        clearItems: true,
        status: "Nothing for you",
      },
    ]);
  }).pipe(Effect.provide(withServer(dispatched, "needs-you")));
});

it.effect(
  "t3_bot_status refuses clearItems without items, long summaries and decides with no question",
  () => {
    const dispatched: Array<OrchestrationV2ServerCommand> = [];
    return Effect.gen(function* () {
      const clearWithoutItems = yield* reportStatus({ clearItems: true, status: "Clear?" });
      expect(declaredFailure(clearWithoutItems)).toMatchObject({
        code: "invalid_request",
        message: "Pass items: [] alongside clearItems: true to clear open items.",
      });
      const tooLong = yield* Effect.flip(
        reportStatus({ items: [{ id: "X", kind: "do", summary: "x".repeat(121) }], status: "" }),
      );
      expect(tooLong).toBeInstanceOf(McpSchema.InvalidParams);
      const bareDecide = yield* Effect.flip(
        reportStatus({
          items: [{ id: "X", kind: "decide", summary: "Go through the interview thread" }],
          status: "",
        }),
      );
      expect(String(bareDecide.message)).toContain("A `decide` needs");
      expect(dispatched).toEqual([]);
    }).pipe(Effect.provide(withServer(dispatched, "needs-you")));
  },
);

it.effect("only the Today publisher can link real Inbox items and it cannot answer them", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const publish = (botId: string, key: string) =>
    reportStatus({
      status: "Briefing ready",
      today: {
        day: "1970-01-01",
        timeZone: "UTC",
        headline: "Free afternoon",
        lines: [
          {
            id: "concert",
            section: "focus",
            title: "Book the hall",
            why: "The hold ends tonight.",
            links: [{ threadId: "bookings", key }],
          },
        ],
      },
    }).pipe(Effect.provide(withServer(dispatched, botId)));
  return Effect.gen(function* () {
    expect(declaredFailure(yield* publish("other", "request-1"))).toMatchObject({
      message: expect.stringContaining("not assigned"),
    });
    expect(declaredFailure(yield* publish("chief", "unknown"))).toMatchObject({
      message: expect.stringContaining("Recheck"),
    });
    expect(dispatched).toEqual([]);
    expect((yield* publish("chief", "request-1")).isError).toBe(false);
    expect(dispatched).toMatchObject([
      {
        type: "thread.bot.report",
        preserveItems: true,
        today: { lines: [{ links: [{ threadId: "bookings", key: "hold" }] }] },
      },
    ]);
  });
});

it.effect("t3_bot_status sends only a signed-up report with a page from its own thread", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const send = (report: string, attachmentId: string) =>
    reportStatus({
      status: "Usage sent",
      reports: [{ report, takeaway: "Google AI Ultra has slack.", attachmentId }],
    });
  return Effect.gen(function* () {
    expect(declaredFailure(yield* send("Daily status", "own-html"))).toMatchObject({
      code: "invalid_request",
      message: expect.stringMatching(/not signed up.*Signed up: AI plan usage.*user's yes/),
    });
    expect(declaredFailure(yield* send("AI plan usage", "other-html"))).toMatchObject({
      code: "invalid_request",
      message: expect.stringContaining("not a page html_render returned in this thread"),
    });
    expect(dispatched).toEqual([]);
    expect((yield* send("ai plan  usage", "own-html")).isError).toBe(false);
    expect(dispatched).toMatchObject([
      {
        type: "thread.bot.report",
        briefings: [
          {
            report: "AI plan usage",
            attachmentId: "own-html",
            height: 900,
            heights: [[375, 1200]],
          },
        ],
      },
    ]);
  }).pipe(Effect.provide(withServer(dispatched, "needs-you")));
});

it.effect("t3_bot_status links a report only to questions its own thread asked", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const decide = {
    id: "GOOG-1",
    kind: "decide",
    summary: "Move Google AI Ultra down",
    question: "Move Google AI Ultra to the $99.99 plan?",
    context: "This week's use would not fit it.",
    options: [
      { label: "Keep it (Recommended)", description: "It fits." },
      { label: "Move", description: "Saves $1,200 a year." },
    ],
  };
  const task = { id: "DO-1", kind: "do", summary: "Call Sam", context: "Confirm the load-in." };
  const send = (requests: readonly string[], items?: readonly object[]) =>
    reportStatus({
      status: "Usage sent",
      ...(items ? { items } : {}),
      reports: [
        { report: "AI plan usage", takeaway: "It has slack.", attachmentId: "own-html", requests },
      ],
    });
  const asked = (id: string, more: object = {}, question: object = {}) => ({
    type: "user_input_request" as const,
    requestId: `fork:inbox:${id}:0`,
    status: "waiting",
    questions: [{ forkRevision: 1, ...question }],
    ...more,
  });
  const turnItems = [
    asked("spare"),
    asked("answered", { status: "completed" }),
    asked("old", { status: "completed", forkReopenedAs: "fork:inbox:new:0" }),
    asked("new"),
    asked("promoted", {}, { forkReportItemId: "GEM-1" }),
    asked("signin", {}, { forkSignInInstanceId: "codex" }),
  ] as never;
  const linked = () => {
    const last = dispatched.at(-1);
    return last?.type === "thread.bot.report" ? last.briefings?.[0]?.requests : undefined;
  };
  return Effect.gen(function* () {
    for (const id of ["GOOG-1", "DO-1", "fork:inbox:signin:0", "fork:inbox:elsewhere:0"])
      expect(declaredFailure(yield* send([id], [task]))).toMatchObject({
        code: "invalid_request",
        message: expect.stringMatching(
          new RegExp(`"${id}" is not a question of yours.*Open now: fork:inbox:spare:0, .*GEM-1`),
        ),
      });
    expect(dispatched).toEqual([]);
    // One sent in the same call, one asked directly, and one the user already answered.
    yield* send(["GOOG-1", "fork:inbox:spare:0", "fork:inbox:answered:0"], [decide]);
    expect(linked()).toEqual(["GOOG-1", "fork:inbox:spare:0", "fork:inbox:answered:0"]);
    // Every id that reaches a question is stored as the one that stays with it.
    yield* send(["fork:inbox:promoted:0", "GEM-1", "fork:inbox:old:0"]);
    expect(linked()).toEqual(["GEM-1", "fork:inbox:new:0"]);
    // Still open from the last run, though this call does not repeat it.
    yield* send(["GOOG-1"]);
    expect(linked()).toEqual(["GOOG-1"]);
    // The same report again, once the bot has dropped its question.
    yield* reportStatus({ status: "Nothing open", items: [], clearItems: true });
    yield* send(["GOOG-1"]);
    expect(linked()).toEqual(["GOOG-1"]);
  }).pipe(Effect.provide(withServer(dispatched, "needs-you", [], turnItems)));
});

it.effect("takes only a review from a thread with no bot, marked as one", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const updates = [{ text: "Evening orders show under the right day", body: "It was wrong." }];
  return Effect.gen(function* () {
    for (const args of [
      { items: [], status: "hi" },
      { updates, reports: [{ report: "Fees", takeaway: "Up.", attachmentId: "fees" }] },
      { updates, clearItems: true },
    ])
      expect(declaredFailure(yield* reportStatus(args))).toMatchObject({ code: "invalid_request" });
    expect(dispatched).toEqual([]);
    yield* reportStatus({ items: [], updates });
    expect(dispatched).toMatchObject([
      {
        type: "thread.bot.report",
        preserveItems: true,
        updates: [{ text: updates[0]!.text, review: true }],
      },
    ]);
  }).pipe(Effect.provide(withServer(dispatched)));
});

it.effect("marks only what a bot calls a review", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const updates = [
    { text: "Evening orders show under the right day", review: true },
    { text: "Dana confirmed March 20", review: false },
  ];
  return Effect.gen(function* () {
    yield* reportStatus({ status: "All fine", updates });
    const [report] = dispatched;
    expect(report?.type === "thread.bot.report" && report.updates).toMatchObject([
      { text: updates[0]!.text, review: true },
      { text: updates[1]!.text },
    ]);
    expect(JSON.stringify(report)).not.toContain('"review":false');
  }).pipe(Effect.provide(withServer(dispatched, "needs-you")));
});

it.effect("set_owner hands a thread to a live bot thread, and clear_owner takes it back", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const set = yield* organize({ action: "set_owner", ownerThreadId: "bot:cfo" }, listing);
    expect(set.isError).toBe(false);
    const cleared = yield* organize({ action: "clear_owner" }, listing);
    expect(cleared.isError).toBe(false);
    const plain = yield* organize({ action: "set_owner", ownerThreadId: "thread:plain" }, listing);
    expect(declaredFailure(plain)).toMatchObject({
      message: "Thread thread:plain is not a live bot thread, so it cannot own threads.",
    });
    const missing = yield* organize({ action: "set_owner" }, listing);
    expect(declaredFailure(missing)).toMatchObject({
      message: expect.stringContaining("requires ownerThreadId"),
    });
    // fork: collab. A bot that is gone can still be taken off.
    yield* organize({ action: "add_owner", ownerThreadId: "bot:cfo" }, listing);
    yield* organize({ action: "remove_owner", ownerThreadId: "bot:gone" }, listing);
    expect(dispatched).toMatchObject([
      { type: "thread.owner.set", threadId, ownerBotThreadId: "bot:cfo" },
      { type: "thread.owner.set", threadId, ownerBotThreadId: null },
      { type: "thread.owner.edit", threadId, change: "add", ownerBotThreadId: "bot:cfo" },
      { type: "thread.owner.edit", threadId, change: "remove", ownerBotThreadId: "bot:gone" },
    ]);
  }).pipe(Effect.provide(withServer(dispatched)));
});

it.effect("set_owner and add_owner refuse a bot thread, while clear_owner still clears", () => {
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  return Effect.gen(function* () {
    const set = yield* organize({ action: "set_owner", ownerThreadId: "bot:cfo" }, listing);
    expect(declaredFailure(set)).toMatchObject({
      code: "invalid_request",
      message: "A bot thread cannot have an owner.",
    });
    const added = yield* organize({ action: "add_owner", ownerThreadId: "bot:cfo" }, listing);
    expect(declaredFailure(added)).toMatchObject({
      code: "invalid_request",
      message: "A bot thread cannot have an owner.",
    });
    const cleared = yield* organize({ action: "clear_owner" }, listing);
    expect(cleared.isError).toBe(false);
    expect(dispatched).toMatchObject([
      { type: "thread.owner.set", threadId, ownerBotThreadId: null },
    ]);
  }).pipe(Effect.provide(withServer(dispatched, "needs-you")));
});

it.effect("t3_pending_request list excludes non-blocking message-mode Inbox requests", () => {
  const createdAt = DateTime.makeUnsafe(0);
  const requests: ReadonlyArray<OrchestrationV2RuntimeRequest> = [
    {
      id: RuntimeRequestId.make("fork:inbox:q-1"),
      nodeId: NodeId.make("node:fork:inbox:q-1"),
      providerTurnId: ProviderTurnId.make("turn-1"),
      nativeRequestRef: null,
      kind: "user_input",
      status: "pending",
      responseCapability: { type: "message" },
      createdAt,
      resolvedAt: null,
    },
    {
      id: RuntimeRequestId.make("live-req-1"),
      nodeId: NodeId.make("node:live-req-1"),
      providerTurnId: ProviderTurnId.make("turn-2"),
      nativeRequestRef: null,
      kind: "user_input",
      status: "pending",
      responseCapability: {
        type: "live",
        providerSessionId: ProviderSessionId.make("fork-bots-session"),
      },
      createdAt,
      resolvedAt: null,
    },
  ];
  return Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const listed = yield* server.callTool({
      name: "t3_pending_request",
      arguments: { action: "list", threadId },
    });
    expect(listed.isError).toBe(false);
    expect(listed.structuredContent).toEqual({ requestIds: ["live-req-1"] });
  }).pipe(
    Effect.provideService(McpSchema.McpServerClient, client),
    Effect.provideService(McpInvocationContext.McpInvocationContext, scope),
    Effect.provide(withServer([], "infra", requests)),
  );
});

it.effect("sendDraft sends for the calling thread alone, and never beside another change", () => {
  const asked: unknown[] = [];
  const dispatched: OrchestrationV2ServerCommand[] = [];
  const call = (more: object, caller = scope) =>
    McpServer.McpServer.use((server) =>
      server.callTool({
        name: "t3_update_request",
        arguments: { requestId: "comma-draft:1", revision: 1, sendDraft: true, ...more },
      }),
    ).pipe(
      Effect.provideService(McpInvocationContext.McpInvocationContext, caller),
      Effect.provideService(McpSchema.McpServerClient, client),
    );
  return Effect.gen(function* () {
    expect((yield* call({ settledAs: "Sent" })).isError).toBe(true);
    expect(asked).toEqual([]);
    const sent = yield* call({});
    expect(sent.structuredContent).toMatchObject({ requestId: "comma-draft:2", open: false });
    expect(asked).toEqual([{ threadId, runId: expect.any(String), requestId: "comma-draft:1" }]);
    expect(dispatched).toEqual([]);
  }).pipe(
    // Given to the server when it is built, as the running app does.
    Effect.provide(
      withServer(dispatched).pipe(
        Layer.provide(
          Layer.succeed(ForkDraftSender, {
            sendOnGoAhead: (input) =>
              Effect.sync(() => {
                asked.push(input);
                return {
                  outcome: "sent" as const,
                  requestId: TurnItemId.make("comma-draft:2"),
                  recipient: "Jordan",
                  text: "Running late",
                };
              }),
            withdrawDraft: (input) =>
              Effect.succeed({ requestId: TurnItemId.make(input.requestId) }),
          }),
        ),
      ),
    ),
  );
});

it("shows an agent the draft the user wrote about, as it reads now", () => {
  const draft = (id: string, more: object) =>
    ({
      id: `comma-draft:${id}`,
      type: "comma_draft",
      draftStatus: "open",
      recipientName: "Baptiste",
      conversationId: `conversation-${id}`,
      text: "Hi, as the user edited it",
      kept: "edited",
      ...more,
    }) as never as OrchestrationV2TurnItem;
  // No word of the exchange is needed for it, only that it waits for the agent.
  const waiting = draft("one", { forkContext: "Why", forkTalk: { id: "t", awaiting: "m" } });
  const quiet = draft("two", {});
  const closed = draft("three", { forkTalk: { id: "t", awaiting: "m" }, draftStatus: "sent" });
  const items = [waiting, quiet, closed];
  const seen = {
    requestId: "comma-draft:one",
    to: "Baptiste",
    revision: 1,
    conversationId: "conversation-one",
    text: "Hi, as the user edited it",
    context: "Why",
  };
  expect(draftsToHandle(items, undefined, 0)).toEqual([seen]);
  expect(draftsToHandle(items, "comma-draft:two", 0)).toMatchObject([
    { requestId: "comma-draft:two", text: seen.text },
  ]);
  expect(draftsToHandle(items, "fork:inbox:hold:0", 0)).toEqual([]);

  // Rewriting it makes another card. The agent still holds the id of the first.
  const replaced = draft("one", { forkTalk: { id: "t" }, draftStatus: "superseded" });
  const rewritten = draft("four", {
    conversationId: "conversation-one",
    text: "Hi, rewritten",
    forkTalk: { id: "t", awaiting: "m", drafts: [{}] },
  });
  const now = [{ requestId: "comma-draft:four", revision: 2, text: "Hi, rewritten" }];
  expect(draftsToHandle([replaced, rewritten], undefined, 0)).toMatchObject(now);
  expect(draftsToHandle([replaced, rewritten], "comma-draft:one", 0)).toMatchObject(now);
});
