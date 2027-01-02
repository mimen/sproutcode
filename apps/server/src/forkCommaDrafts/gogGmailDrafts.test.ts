// fork: comma-drafts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  MessageId,
  NodeId,
  ProjectId,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2ServerCommand,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Layer from "effect/Layer";

import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as CommaDraftCards from "./CommaDraftCards.ts";
import * as CommaDrafts from "./CommaDrafts.ts";
import type { CommaDraftItem } from "./commaDraftStatus.ts";
import { GO_AHEAD_REFUSALS, readGoAhead } from "./draftGoAhead.ts";
import {
  extractGmailAttachments,
  extractGmailPlainBody,
  type GogGmailClient,
  type GogGmailDraftSnapshot,
  gogGmailConversationId,
  makeGogGmailClient,
  parseGmailAddressHeader,
  recipientSummary,
} from "./gogGmailDrafts.ts";

const encodeB64Url = (text: string) => Buffer.from(text, "utf8").toString("base64url");

it("parses RFC 5322 To/Cc headers with quoted commas and computes recipient summaries", () => {
  expect(
    parseGmailAddressHeader('"Smith, Jane" <jane@agency.com>, Dave <dave@trip.co>, team@auf.com'),
  ).toEqual(["Smith Jane <jane@agency.com>", "Dave <dave@trip.co>", "team@auf.com"]);
  expect(recipientSummary(["Dave <dave@trip.co>"])).toEqual({
    recipientName: "Dave",
    recipientAddress: "dave@trip.co",
  });
  expect(recipientSummary(["Dave <dave@trip.co>", "sam@trip.co"])).toEqual({
    recipientName: "Dave +1",
    recipientAddress: "dave@trip.co",
  });
  expect(recipientSummary([])).toEqual({
    recipientName: "Email draft",
    recipientAddress: "",
  });
});

it("extracts plain text bodies with CRLF normalization, HTML fallback, and attachments", () => {
  expect(
    extractGmailPlainBody({
      mimeType: "multipart/mixed",
      parts: [
        {
          mimeType: "multipart/alternative",
          parts: [
            {
              mimeType: "text/plain",
              body: { data: encodeB64Url("Hi Dave,\r\n\r\nCan we lock Friday?\r\n") },
            },
            {
              mimeType: "text/html",
              body: { data: encodeB64Url("<div>Hi Dave</div>") },
            },
          ],
        },
        { mimeType: "application/pdf", filename: "offer.pdf", body: { size: 1024 } },
      ],
    }),
  ).toBe("Hi Dave,\n\nCan we lock Friday?");

  expect(
    extractGmailPlainBody({
      mimeType: "text/html",
      body: {
        data: encodeB64Url("<div>Hello &amp; welcome</div><div><br></div><div>Line two</div>"),
      },
    }),
  ).toBe("Hello & welcome\n\nLine two");

  expect(
    extractGmailAttachments({
      mimeType: "multipart/mixed",
      parts: [
        { mimeType: "text/plain", body: { data: encodeB64Url("body") } },
        { mimeType: "application/pdf", filename: "rider.pdf" },
      ],
    }),
  ).toEqual(["rider.pdf"]);
});

it.effect(
  "runs gog CLI for draft create, get, update, send, history, and clear auth errors",
  () => {
    const calls: Array<ReadonlyArray<string>> = [];
    const draftPayload = (overrides?: {
      readonly to?: string;
      readonly cc?: string;
      readonly subject?: string;
      readonly body?: string;
      readonly internalDate?: string;
      readonly inReplyTo?: string;
    }) => ({
      draft: {
        id: "r-100",
        message: {
          id: "m-200",
          threadId: "t-300",
          internalDate: overrides?.internalDate ?? "1798843082000",
          labelIds: ["DRAFT"],
          payload: {
            mimeType: "multipart/alternative",
            headers: [
              { name: "From", value: "milad@afternoonumbrellafriends.com" },
              { name: "To", value: overrides?.to ?? "dave@thetrip.uk" },
              ...(overrides?.cc ? [{ name: "Cc", value: overrides.cc }] : []),
              { name: "Subject", value: overrides?.subject ?? "Re: Umbrella Weekend" },
              ...(overrides?.inReplyTo
                ? [{ name: "In-Reply-To", value: overrides.inReplyTo }]
                : []),
            ],
            parts: [
              {
                mimeType: "text/plain",
                body: { data: encodeB64Url(overrides?.body ?? "Hey Dave, confirming your set.") },
              },
            ],
          },
        },
      },
    });

    const runnerLayer = Layer.succeed(
      ProcessRunner.ProcessRunner,
      ProcessRunner.ProcessRunner.of({
        run: (input: ProcessRunner.ProcessRunInput) => {
          calls.push(input.args);
          const joined = input.args.join(" ");
          if (joined.includes("expired@example.com")) {
            return Effect.succeed({
              code: 4 as never,
              stdout: JSON.stringify({
                error: {
                  class: "auth_required",
                  code: 4,
                  message: "No auth for gmail expired@example.com",
                },
              }),
              stderr: "No auth for gmail expired@example.com",
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            });
          }
          if (joined.includes("gmail drafts get r-missing")) {
            return Effect.succeed({
              code: 5 as never,
              stdout: JSON.stringify({
                error: { class: "not_found", code: 5, message: "Google API error (404 notFound)" },
              }),
              stderr: "",
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            });
          }
          if (joined.includes("gmail get msg-reply")) {
            return Effect.succeed({
              code: 0 as never,
              stdout: JSON.stringify({ headers: { Subject: "Umbrella Weekend" } }),
              stderr: "",
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            });
          }
          if (joined.includes("gmail drafts create")) {
            return Effect.succeed({
              code: 0 as never,
              stdout: JSON.stringify({ draftId: "r-100", threadId: "t-300" }),
              stderr: "Note: Using direct access token",
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            });
          }
          if (joined.includes("gmail drafts update")) {
            return Effect.succeed({
              code: 0 as never,
              stdout: JSON.stringify({ draftId: "r-100", threadId: "t-300" }),
              stderr: "",
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            });
          }
          if (joined.includes("gmail drafts get r-100")) {
            return Effect.succeed({
              code: 0 as never,
              stdout: JSON.stringify(draftPayload({ inReplyTo: "<orig@mail.gmail.com>" })),
              stderr: "",
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            });
          }
          if (joined.includes("gmail thread get t-300")) {
            return Effect.succeed({
              code: 0 as never,
              stdout: JSON.stringify({
                thread: {
                  id: "t-300",
                  messages: [
                    {
                      id: "m-1",
                      internalDate: "1798800000000",
                      labelIds: ["INBOX"],
                      payload: {
                        mimeType: "text/plain",
                        headers: [{ name: "From", value: "Dave <dave@thetrip.uk>" }],
                        body: { data: encodeB64Url("Sounds great!") },
                      },
                    },
                    {
                      id: "m-draft",
                      internalDate: "1798843082000",
                      labelIds: ["DRAFT"],
                      payload: {
                        mimeType: "text/plain",
                        headers: [],
                        body: { data: encodeB64Url("draft") },
                      },
                    },
                  ],
                },
              }),
              stderr: "",
              timedOut: false,
              stdoutTruncated: false,
              stderrTruncated: false,
              stdoutInvalidUtf8: false,
              stderrInvalidUtf8: false,
            });
          }
          return Effect.succeed({
            code: 0 as never,
            stdout: JSON.stringify({ messageId: "m-sent", threadId: "t-300" }),
            stderr: "",
            timedOut: false,
            stdoutTruncated: false,
            stderrTruncated: false,
            stdoutInvalidUtf8: false,
            stderrInvalidUtf8: false,
          });
        },
      } as unknown as ProcessRunner.ProcessRunner["Service"]),
    );

    return Effect.gen(function* () {
      const client = yield* makeGogGmailClient({ gogCommand: "gog" });
      const created = yield* client.createDraft({
        account: "milad@afternoonumbrellafriends.com",
        to: ["dave@thetrip.uk"],
        replyToMessageId: "msg-reply",
        text: "Hey Dave, confirming your set.",
      });
      expect(created.draftId).toBe("r-100");
      expect(created.gmailThreadId).toBe("t-300");
      expect(created.subject).toBe("Re: Umbrella Weekend");
      expect(calls[0]).toContain("msg-reply");
      expect(calls[1]).toContain("--html-from-text");
      expect(calls[1]).toContain("--reply-to-message-id");

      yield* client.updateDraft({
        account: "milad@afternoonumbrellafriends.com",
        draftId: "r-100",
        to: ["dave@thetrip.uk"],
        cc: [],
        subject: "Re: Umbrella Weekend",
        text: "Updated body",
      });
      const updateArgs = calls.find((args) => args.includes("update"))!;
      expect(updateArgs).toContain("--cc");
      expect(updateArgs[updateArgs.indexOf("--cc") + 1]).toBe("");

      expect(yield* client.getDraft("milad@afternoonumbrellafriends.com", "r-missing")).toBe(
        "gone",
      );

      const authError = yield* Effect.flip(client.getDraft("expired@example.com", "r-100"));
      expect(authError.reason).toBe("not_configured");
      expect(authError.message).toContain(
        "Gmail sign-in expired or is missing for expired@example.com",
      );
      expect(authError.message).not.toContain("Comma");

      const history = yield* client.threadHistory("milad@afternoonumbrellafriends.com", "t-300");
      expect(history.messages).toHaveLength(1);
      expect(history.messages[0]).toMatchObject({
        id: "m-1",
        sender: "Dave",
        isFromMe: false,
        text: "Sounds great!",
      });
    }).pipe(Effect.provide(Layer.mergeAll(runnerLayer, NodeServices.layer)));
  },
);

const makeGmailScene = (
  initialItems: ReadonlyArray<OrchestrationV2TurnItem>,
  gog: GogGmailClient,
  commaFetch?: typeof globalThis.fetch,
) => {
  const threadId = ThreadId.make("thread:talent");
  const dispatched: Array<OrchestrationV2ServerCommand> = [];
  const sentMessages: Array<{ readonly text: string; readonly mode: string }> = [];
  const items = [...initialItems];
  const commaFetchCalls: Array<string> = [];

  const threadsLayer = Layer.succeed(
    Threads.ThreadManagementService,
    Threads.ThreadManagementService.of({
      getThreadShell: () =>
        Effect.succeed({
          id: threadId,
          projectId: ProjectId.make("project:1"),
          botId: null,
          activeRunId: RunId.make("run:agent-woken"),
          handoff: null,
        } as never),
      getThreadRecords: (_tid: ThreadId, kinds: ReadonlyArray<string>) =>
        Effect.succeed({
          runs: kinds.includes("runs")
            ? [
                {
                  id: RunId.make("run:agent-woken"),
                  rootNodeId: NodeId.make("node:1"),
                  userMessageId: MessageId.make("msg:agent-wake"),
                },
              ]
            : [],
          messages: kinds.includes("messages")
            ? [{ id: MessageId.make("msg:agent-wake"), createdBy: "agent" }]
            : [],
          turnItems: kinds.includes("turnItems") ? items : [],
        } as never),
      dispatch: (command: OrchestrationV2ServerCommand) => {
        dispatched.push(command);
        if (command.type === "comma_draft.record") {
          const next = {
            ...command,
            id: command.turnItemId,
            type: "comma_draft",
            status: "completed",
            startedAt: DateTime.makeUnsafe(0),
            completedAt: DateTime.makeUnsafe(0),
          } as unknown as OrchestrationV2TurnItem;
          const idx = items.findIndex((item) => item.id === command.turnItemId);
          if (idx >= 0) items[idx] = next;
          else items.push(next);
        }
        return Effect.void as never;
      },
      sendToThread: (input: { readonly text: string; readonly mode: string }) => {
        sentMessages.push({ text: input.text, mode: input.mode });
        return Effect.succeed({} as never);
      },
    } as unknown as Threads.ThreadManagementService["Service"]),
  );

  const openCardsLayer = Layer.succeed(
    CommaDraftCards.CommaDraftCards,
    CommaDraftCards.CommaDraftCards.of({
      replyWatches: () => Effect.succeed([]),
      open: (conversationId) =>
        Effect.succeed(
          items.filter(
            (item): item is CommaDraftItem =>
              item.type === "comma_draft" &&
              item.draftStatus === "open" &&
              item.conversationId === conversationId,
          ),
        ),
      unsettled: () =>
        Effect.succeed(items.filter((item): item is CommaDraftItem => item.type === "comma_draft")),
    }),
  );

  const layer = Layer.effect(
    CommaDrafts.CommaDrafts,
    CommaDrafts.make(
      Effect.succeed({
        secret: "secret",
        apiOrigin: "https://comma.test",
        appOrigin: "https://comma.test",
      }),
      gog,
    ),
  ).pipe(
    Layer.provide(
      Layer.mergeAll(
        threadsLayer,
        openCardsLayer,
        SecureRandom.layerWebCrypto,
        NodeServices.layer,
        FetchHttpClient.layer.pipe(
          Layer.provide(
            Layer.succeed(
              FetchHttpClient.Fetch,
              commaFetch ??
                ((async (url: string | URL) => {
                  commaFetchCalls.push(String(url));
                  return new Response(JSON.stringify({ items: [] }), { status: 200 });
                }) as typeof globalThis.fetch),
            ),
          ),
        ),
      ),
    ),
  );

  return { threadId, items, dispatched, sentMessages, commaFetchCalls, layer };
};

it.effect(
  "opens existing Gmail drafts in agent-woken runs, edits To/Cc/Subject/Body, sends directly when untouched, and skips Comma sync",
  () => {
    let remote: GogGmailDraftSnapshot = {
      account: "milad@afternoonumbrellafriends.com",
      draftId: "r-soraya",
      messageId: "m-soraya-1",
      threadId: "t-soraya",
      internalDateMs: 1_000,
      fromAccount: "milad@afternoonumbrellafriends.com",
      to: ["soraya@agency.com"],
      cc: [],
      subject: "Umbrella Weekend",
      text: "Hi Soraya, we would love to host you.",
      attachments: [],
      url: "https://mail.google.com/mail/?authuser=milad%40afternoonumbrellafriends.com#drafts/m-soraya-1",
    };
    let updateCalls = 0;
    let sendCalls = 0;
    let deleteCalls = 0;

    const gog: GogGmailClient = {
      getDraft: () => Effect.succeed(remote),
      createDraft: (input) =>
        Effect.succeed({
          ...remote,
          draftId: "r-restored",
          internalDateMs: 3_000,
          to: [...(input.to ?? [])],
          cc: [...(input.cc ?? [])],
          subject: input.subject ?? "",
          text: input.text,
        }),
      updateDraft: (input) => {
        updateCalls += 1;
        remote = {
          ...remote,
          internalDateMs: remote.internalDateMs + 500,
          to: [...(input.to ?? remote.to)],
          cc: [...(input.cc ?? remote.cc)],
          subject: input.subject,
          text: input.text,
        };
        return Effect.succeed(remote);
      },
      sendDraft: () => {
        sendCalls += 1;
        return Effect.succeed({ messageId: "m-sent-1", threadId: "t-soraya" });
      },
      deleteDraft: () => {
        deleteCalls += 1;
        return Effect.succeed("deleted");
      },
      threadHistory: () => Effect.succeed({ messages: [] }),
    };

    const scene = makeGmailScene([], gog);

    return Effect.gen(function* () {
      const drafts = yield* CommaDrafts.CommaDrafts;
      // Works in an agent-woken run on a non-bot thread, read-only without calling updateDraft.
      const opened = yield* drafts.prepareGmail(
        {
          account: "milad@afternoonumbrellafriends.com",
          draftId: "r-soraya",
          context: "Existing Soraya invite draft ready to review.",
          title: "Email Soraya about Umbrella Weekend",
          wakeOnSend: true,
        },
        { threadId: scene.threadId },
      );
      expect(opened.card).toBe(true);
      expect(opened.to).toEqual(["soraya@agency.com"]);
      expect(updateCalls).toBe(0);

      // Comma background sync never polls gmail:* cards.
      yield* drafts.sync(undefined);
      expect(scene.commaFetchCalls).toEqual([]);

      const cardId = TurnItemId.make(opened.requestId!);
      // Save edits To, Cc, Subject, and Body via gog updateDraft.
      const saved = yield* drafts.act({
        threadId: scene.threadId,
        turnItemId: cardId,
        expected: { draftId: "r-soraya", draftUpdatedAt: 1_000 },
        action: {
          type: "save",
          to: ["Dave <dave@thetrip.uk>"],
          cc: ["shonna@afternoonumbrellafriends.com"],
          subject: "Umbrella Weekend 2027",
          text: "Updated body for Dave.",
        },
      });
      expect(saved).toEqual({
        outcome: "saved",
        savedVersion: { draftId: "r-soraya", draftUpdatedAt: 1_500 },
      });
      expect(updateCalls).toBe(1);

      // Sending without further edits sends the Gmail draft directly without another updateDraft.
      const sent = yield* drafts.act({
        threadId: scene.threadId,
        turnItemId: cardId,
        expected: { draftId: "r-soraya", draftUpdatedAt: 1_500 },
        action: {
          type: "send",
          to: ["Dave <dave@thetrip.uk>"],
          cc: ["shonna@afternoonumbrellafriends.com"],
          subject: "Umbrella Weekend 2027",
          text: "Updated body for Dave.",
        },
      });
      expect(sent).toEqual({ outcome: "sent" });
      expect(updateCalls).toBe(1);
      expect(sendCalls).toBe(1);
      expect(deleteCalls).toBe(0);
      expect(scene.sentMessages[0]?.text).toContain("To: Dave <dave@thetrip.uk>");
      expect(scene.sentMessages[0]?.text).toContain("Cc: shonna@afternoonumbrellafriends.com");
      expect(scene.sentMessages[0]?.text).toContain("Subject: Umbrella Weekend 2027");
      expect(scene.sentMessages[0]?.text).toContain("Updated body for Dave.");
    }).pipe(Effect.provide(scene.layer));
  },
);

it("refuses typed go-ahead if Gmail draft To, Cc, or From changed", () => {
  const baseCard = {
    id: TurnItemId.make("comma-draft:1"),
    threadId: ThreadId.make("thread:1"),
    runId: RunId.make("run:1"),
    nodeId: NodeId.make("node:1"),
    ordinal: 1,
    type: "comma_draft",
    status: "completed",
    startedAt: DateTime.makeUnsafe(0),
    completedAt: DateTime.makeUnsafe(0),
    conversationId: gogGmailConversationId("milad@auf.com", "r-1"),
    draftId: "r-1",
    draftUpdatedAt: 100,
    platform: "gmail",
    recipientName: "Dave",
    recipientAddress: "dave@trip.uk",
    fromAccount: "milad@auf.com",
    to: ["dave@trip.uk"],
    cc: [],
    subject: "Hi",
    text: "Hello",
    attachments: [],
    url: "https://mail.google.com/mail/?authuser=milad%40auf.com#drafts/m1",
    draftStatus: "superseded",
    forkTalk: {
      id: "comma-draft:1",
      awaiting: "typed:1",
      messages: [
        {
          id: "typed:1",
          from: "user",
          text: "send it",
          at: "2027-01-01T12:00:00.000Z",
          revision: 1,
          draft: { draftId: "r-1", draftUpdatedAt: 100, text: "Hello", subject: "Hi" },
        },
      ],
    },
  } as unknown as CommaDraftItem;

  const rewrittenWithExtraCc = {
    ...baseCard,
    id: TurnItemId.make("comma-draft:2"),
    ordinal: 2,
    draftStatus: "open",
    cc: ["surprise@outside.com"],
    forkTalk: {
      ...baseCard.forkTalk!,
      drafts: [
        {
          draftId: "r-1",
          text: "Hello",
          subject: "Hi",
          at: "2027-01-01T12:00:00.000Z",
        },
      ],
    },
  } as unknown as CommaDraftItem;

  const result = readGoAhead({
    cards: [baseCard, rewrittenWithExtraCc],
    card: rewrittenWithExtraCc,
    message: {
      id: MessageId.make("typed:1"),
      createdBy: "user",
      creationSource: "web",
    } as never,
    runId: RunId.make("run:1"),
    wordsRunId: RunId.make("run:1"),
    nowMs: Date.parse("2027-01-01T12:01:00.000Z"),
  });
  expect(result).toEqual({ refused: GO_AHEAD_REFUSALS.recipients });
});

it.effect(
  "blocks Comma Gmail prepare/send/restore and lets t3_gmail_draft supersede and discard a legacy Comma Gmail card",
  () => {
    const legacyCard = {
      id: TurnItemId.make("comma-draft:legacy-1"),
      threadId: ThreadId.make("thread:talent"),
      runId: RunId.make("run:agent-woken"),
      nodeId: NodeId.make("node:1"),
      ordinal: 1,
      type: "comma_draft",
      status: "completed",
      startedAt: DateTime.makeUnsafe(0),
      completedAt: DateTime.makeUnsafe(0),
      conversationId: "q17legacyconv",
      draftId: "comma-draft-id-1",
      draftUpdatedAt: 100,
      platform: "gmail",
      recipientName: "Dave",
      recipientAddress: "dave@agency.example",
      subject: "Re: Umbrella Weekend",
      text: "Old Comma draft",
      attachments: [],
      url: "https://comma.test/c/q17legacyconv",
      draftStatus: "open",
    } as unknown as OrchestrationV2TurnItem;

    const remote: GogGmailDraftSnapshot = {
      account: "milad@afternoonumbrellafriends.com",
      draftId: "r-migrated",
      messageId: "m-migrated",
      threadId: "t-migrated",
      internalDateMs: 2_000,
      fromAccount: "milad@afternoonumbrellafriends.com",
      to: ["dave@agency.example"],
      cc: [],
      subject: "Re: Umbrella Weekend",
      text: "Migrated body",
      attachments: [],
      url: "https://mail.google.com/mail/?authuser=milad%40afternoonumbrellafriends.com#drafts/m-migrated",
    };

    const gog: GogGmailClient = {
      getDraft: () => Effect.succeed(remote),
      createDraft: () => Effect.succeed(remote),
      updateDraft: () => Effect.succeed(remote),
      sendDraft: () => Effect.succeed({ messageId: "m-sent", threadId: "t-migrated" }),
      deleteDraft: () => Effect.succeed("deleted"),
      threadHistory: () => Effect.succeed({ messages: [] }),
    };

    const commaRoutes: Array<string> = [];
    const scene = makeGmailScene([legacyCard], gog, (async (url: string | URL) => {
      const route = String(url).split("/comma/t3-drafts/")[1]!;
      commaRoutes.push(route);
      if (route === "prepare") {
        return new Response(JSON.stringify({ error: "gmail_unsupported" }), { status: 422 });
      }
      return new Response(JSON.stringify({ status: "discarded" }), { status: 200 });
    }) as typeof globalThis.fetch);

    return Effect.gen(function* () {
      const drafts = yield* CommaDrafts.CommaDrafts;

      // Refuses open Comma Gmail conversationId before calling Comma at all.
      const localErr = yield* Effect.flip(
        drafts.prepare(
          { to: "q17legacyconv", text: "Hi", force: true, context: "test" },
          { threadId: scene.threadId },
        ),
      );
      expect(localErr.message).toContain("Use t3_gmail_draft instead.");
      expect(commaRoutes).toEqual([]);

      // Unseen Gmail conversationId rejected by Comma's pre-write guard without discarding.
      const remoteErr = yield* Effect.flip(
        drafts.prepare(
          { to: "q17gmailnew", text: "Hi", context: "test" },
          { threadId: scene.threadId },
        ),
      );
      expect(remoteErr.message).toContain("Use t3_gmail_draft instead.");
      expect(commaRoutes).toEqual(["prepare"]);

      // User-facing copy when pressing Send on a legacy Comma Gmail card (no tool name jargon).
      const sendErr = yield* Effect.flip(
        drafts.act({
          threadId: scene.threadId,
          turnItemId: TurnItemId.make("comma-draft:legacy-1"),
          expected: { draftId: "comma-draft-id-1", draftUpdatedAt: 100 },
          action: { type: "send", text: "Old Comma draft" },
        }),
      );
      expect(sendErr.message).toContain("Email drafts moved to Gmail.");
      expect(sendErr.message).not.toContain("t3_gmail_draft");

      // Subagent call that cannot record a new card must NOT supersede or discard the legacy card.
      const subagentMigrated = yield* drafts.prepareGmail(
        {
          account: "milad@afternoonumbrellafriends.com",
          to: ["dave@agency.example"],
          subject: "Re: Umbrella Weekend",
          text: "Migrated body",
          context: "Migrated off Comma.",
          requestId: RuntimeRequestId.make("comma-draft:legacy-1"),
        },
        { threadId: scene.threadId, subagent: true },
      );
      expect(subagentMigrated.card).toBe(false);
      expect(commaRoutes).toEqual(["prepare"]);
      const stillOpen = scene.items.find((item) => item.id === "comma-draft:legacy-1");
      expect(stillOpen?.type === "comma_draft" && stillOpen.draftStatus).toBe("open");

      // Active run records the new card first, then discards and supersedes the legacy Comma card.
      const migrated = yield* drafts.prepareGmail(
        {
          account: "milad@afternoonumbrellafriends.com",
          to: ["dave@agency.example"],
          subject: "Re: Umbrella Weekend",
          text: "Migrated body",
          context: "Migrated off Comma.",
          requestId: RuntimeRequestId.make("comma-draft:legacy-1"),
        },
        { threadId: scene.threadId },
      );
      expect(migrated.card).toBe(true);
      expect(commaRoutes).toEqual(["prepare", "discard"]);
      const retired = scene.items.find((item) => item.id === "comma-draft:legacy-1");
      expect(retired?.type === "comma_draft" && retired.draftStatus).toBe("superseded");
    }).pipe(Effect.provide(scene.layer));
  },
);
