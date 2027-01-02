// fork: comma-drafts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  MessageId,
  NodeId,
  ProjectId,
  RunId,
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
      expect(updateArgs).not.toContain("--clear-reply-context");

      yield* client.updateDraft({
        account: "milad@afternoonumbrellafriends.com",
        draftId: "r-100",
        to: ["dave@thetrip.uk"],
        subject: "Re: Umbrella Weekend",
        text: "Attaching to reply thread",
        replyToMessageId: "msg-reply",
        threadId: "t-300",
        replyAll: true,
        quote: true,
        autoFromAddressedAlias: true,
      });
      const replyUpdateArgs = calls.filter((args) => args.includes("update"))[1]!;
      expect(replyUpdateArgs).toContain("--reply-to-message-id");
      expect(replyUpdateArgs[replyUpdateArgs.indexOf("--reply-to-message-id") + 1]).toBe(
        "msg-reply",
      );
      expect(replyUpdateArgs).not.toContain("--thread-id");
      expect(replyUpdateArgs).toContain("--reply-all");
      expect(replyUpdateArgs).toContain("--quote");
      expect(replyUpdateArgs).toContain("--auto-from-addressed-alias");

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
            Layer.succeed(FetchHttpClient.Fetch, (async (url: string | URL) => {
              commaFetchCalls.push(String(url));
              return new Response(JSON.stringify({ items: [] }), { status: 200 });
            }) as typeof globalThis.fetch),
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
  "passes replyToMessageId and threadId through when t3_gmail_draft updates an existing draft",
  () => {
    const updateInputs: Array<Parameters<GogGmailClient["updateDraft"]>[0]> = [];
    const standalone: GogGmailDraftSnapshot = {
      account: "milad@afternoonumbrellafriends.com",
      draftId: "r-standalone",
      messageId: "m-standalone",
      threadId: "t-old",
      internalDateMs: 1000,
      fromAccount: "milad@afternoonumbrellafriends.com",
      to: ["fletch@agency.com"],
      cc: [],
      subject: "Re: Fletch for Umbrella Weekend",
      text: "Original body",
      attachments: [],
      url: "https://mail.google.com/mail/?authuser=milad%40afternoonumbrellafriends.com#drafts/m-standalone",
    };
    const gog: GogGmailClient = {
      getDraft: () => Effect.succeed(standalone),
      createDraft: () => Effect.die("unexpected createDraft"),
      updateDraft: (input) => {
        updateInputs.push(input);
        return Effect.succeed({
          ...standalone,
          threadId: "t-reply-target",
          gmailThreadId: "t-reply-target",
          internalDateMs: 2000,
          text: input.text,
          subject: input.subject,
          to: input.to ?? standalone.to,
          cc: input.cc ?? standalone.cc,
        });
      },
      sendDraft: () => Effect.die("unexpected sendDraft"),
      deleteDraft: () => Effect.die("unexpected deleteDraft"),
      threadHistory: () => Effect.succeed({ messages: [] }),
    };
    const scene = makeGmailScene([], gog);
    return Effect.gen(function* () {
      const service = yield* CommaDrafts.CommaDrafts;
      const attached = yield* service.prepareGmail(
        {
          account: "milad@afternoonumbrellafriends.com",
          draftId: "r-standalone",
          replyToMessageId: "msg-fletch-1",
          context: "Attach standalone Fletch draft to the booking thread.",
        },
        { threadId: scene.threadId },
      );
      expect(attached.threadId).toBe("t-reply-target");
      expect(updateInputs).toHaveLength(1);
      expect(updateInputs[0]).toMatchObject({
        draftId: "r-standalone",
        replyToMessageId: "msg-fletch-1",
        text: "Original body",
        to: ["fletch@agency.com"],
      });
      const recorded = scene.items.find(
        (item): item is CommaDraftItem =>
          item.type === "comma_draft" && item.draftStatus === "open",
      );
      expect(recorded?.gmailThreadId).toBe("t-reply-target");
    }).pipe(Effect.provide(scene.layer));
  },
);

it.effect(
  "closes open Gmail cards on sync when deleted in Gmail, and lets agents withdraw unedited drafts",
  () => {
    let remoteState: GogGmailDraftSnapshot | "gone" = {
      account: "milad@afternoonumbrellafriends.com",
      draftId: "r-clear-1",
      messageId: "m-clear-1",
      threadId: "t-clear-1",
      internalDateMs: 1000,
      fromAccount: "milad@afternoonumbrellafriends.com",
      to: ["dave@thetrip.uk"],
      cc: [],
      subject: "The Trip",
      text: "Draft body",
      attachments: [],
      url: "https://mail.google.com/mail/?authuser=milad%40afternoonumbrellafriends.com#drafts/m-clear-1",
    };
    let deleteCalls = 0;
    const gog: GogGmailClient = {
      getDraft: () => Effect.succeed(remoteState),
      createDraft: () => Effect.succeed(remoteState as GogGmailDraftSnapshot),
      updateDraft: () => Effect.die("unexpected updateDraft"),
      sendDraft: () => Effect.die("unexpected sendDraft"),
      deleteDraft: () =>
        Effect.sync(() => {
          deleteCalls += 1;
          remoteState = "gone";
          return "deleted" as const;
        }),
      threadHistory: () => Effect.succeed({ messages: [] }),
    };
    const scene = makeGmailScene([], gog);
    return Effect.gen(function* () {
      const service = yield* CommaDrafts.CommaDrafts;
      const first = yield* service.prepareGmail(
        {
          account: "milad@afternoonumbrellafriends.com",
          draftId: "r-clear-1",
          context: "The Trip email.",
        },
        { threadId: scene.threadId },
      );

      // Deleted outside T3 via gog -> sync closes the open Gmail card.
      remoteState = "gone";
      yield* service.sync({ threadId: scene.threadId });
      const afterSync = scene.items.find(
        (item): item is CommaDraftItem =>
          item.type === "comma_draft" && item.id === first.requestId,
      );
      expect(afterSync?.draftStatus).toBe("discarded");

      // Re-open a fresh unedited draft card and withdraw via agent.
      remoteState = {
        account: "milad@afternoonumbrellafriends.com",
        draftId: "r-clear-2",
        messageId: "m-clear-2",
        threadId: "t-clear-2",
        internalDateMs: 2000,
        fromAccount: "milad@afternoonumbrellafriends.com",
        to: ["ero@agency.com"],
        cc: [],
        subject: "ERO808",
        text: "Hey",
        attachments: [],
        url: "https://mail.google.com/mail/?authuser=milad%40afternoonumbrellafriends.com#drafts/m-clear-2",
      };
      const second = yield* service.prepareGmail(
        {
          account: "milad@afternoonumbrellafriends.com",
          draftId: "r-clear-2",
          context: "ERO808 email.",
        },
        { threadId: scene.threadId },
      );
      yield* service.withdrawDraft({
        threadId: scene.threadId,
        requestId: second.requestId! as never,
      });
      expect(deleteCalls).toBe(1);
      const afterWithdraw = scene.items.find(
        (item): item is CommaDraftItem =>
          item.type === "comma_draft" && item.id === second.requestId,
      );
      expect(afterWithdraw?.draftStatus).toBe("discarded");

      // Refuses to withdraw a draft the user edited in Gmail.
      remoteState = {
        account: "milad@afternoonumbrellafriends.com",
        draftId: "r-clear-3",
        messageId: "m-clear-3",
        threadId: "t-clear-3",
        internalDateMs: 3000,
        fromAccount: "milad@afternoonumbrellafriends.com",
        to: ["ero@agency.com"],
        cc: [],
        subject: "ERO808",
        text: "Original",
        attachments: [],
        url: "https://mail.google.com/mail/?authuser=milad%40afternoonumbrellafriends.com#drafts/m-clear-3",
      };
      const third = yield* service.prepareGmail(
        {
          account: "milad@afternoonumbrellafriends.com",
          draftId: "r-clear-3",
          context: "ERO808 email.",
        },
        { threadId: scene.threadId },
      );
      remoteState = { ...remoteState, internalDateMs: 4000, text: "User edited in Gmail" };
      const refused = yield* Effect.flip(
        service.withdrawDraft({
          threadId: scene.threadId,
          requestId: third.requestId! as never,
        }),
      );
      expect(refused.message).toContain("edited this draft in Gmail");
      expect(deleteCalls).toBe(1);
    }).pipe(Effect.provide(scene.layer));
  },
);
