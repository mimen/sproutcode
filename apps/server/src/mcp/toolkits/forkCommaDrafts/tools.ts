// fork: comma-drafts
import { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";
import { RuntimeRequestId, TrimmedNonEmptyString } from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as CommaDrafts from "../../../forkCommaDrafts/CommaDrafts.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

/** What a list says of a draft before it is opened. A topic is shared by messages to several people. */
const gist = Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(120)));
const topic = Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(40)));

export const CommaDraftInput = Schema.Struct({
  to: TrimmedNonEmptyString.annotate({
    description:
      "A Comma conversation id (required for Slack), an iMessage chat GUID, or a phone number or iMessage email (works even when no conversation exists yet; Send starts a new iMessage or SMS thread). For email, use t3_gmail_draft.",
  }),
  text: Schema.String.annotate({ description: "The message, exactly as it would be sent." }),
  recipientName: Schema.optional(
    TrimmedNonEmptyString.check(Schema.isMaxLength(120)).annotate({
      description:
        "Display name for a new iMessage or SMS recipient when they are not in Contacts.",
    }),
  ),
  context: TrimmedNonEmptyString.check(Schema.isMaxLength(8000)).annotate({
    description:
      "Private Inbox Markdown. Explain this recipient's request and why this reply fits. Opens with the answer to what the user asked about the draft. Never sent.",
  }),
  title: Schema.optional(
    TrimmedNonEmptyString.check(Schema.isMaxLength(80)).annotate({
      description:
        'How the Inbox lists it: the act and what it is about, like "Tell Maya who to find Friday". Never sent.',
    }),
  ),
  gist: gist.annotate({
    description: "One line: what they want and what yours says. Never its text.",
  }),
  topic: topic.annotate({
    description: 'The event or matter it belongs to, like "Spring fair". Reuse one in use.',
  }),
  requestId: Schema.optional(RuntimeRequestId).annotate({
    description: "The answered request this carries out. The draft takes its place in the Inbox.",
  }),
  note: Schema.optional(
    Schema.String.annotate({
      description: "Private context shown above the draft in Comma's own composer. Never sent.",
    }),
  ),
  attachments: Schema.optional(
    Schema.Array(Schema.String).annotate({ description: "Absolute paths of files to attach." }),
  ),
  force: Schema.optional(
    Schema.Boolean.annotate({
      description: "Replace an unsent draft the user typed in Comma. Only when the user asked.",
    }),
  ),
  wakeOnSend: Schema.optional(
    Schema.Boolean.annotate({
      description:
        "Queue one run with the sent text and conversation id when sent. Leave off unless you must act right after.",
    }),
  ),
});

export const CommaDraftResult = Schema.Struct({
  conversationId: Schema.String,
  recipient: Schema.String,
  platform: ForkCommaDraftPlatform,
  card: Schema.Boolean,
  requestId: Schema.optional(Schema.String),
  newConversation: Schema.optional(Schema.Boolean),
  note: Schema.String,
});

export const GmailDraftInput = Schema.Struct({
  account: TrimmedNonEmptyString.annotate({
    description: "Gmail account authenticated in gog (e.g. milad@afternoonumbrellafriends.com).",
  }),
  draftId: Schema.optional(TrimmedNonEmptyString).annotate({
    description:
      "Existing Gmail draft ID. Pass alone with account and context to open it as a card without editing, or with text/to/cc/subject to update it.",
  }),
  to: Schema.optional(Schema.Array(TrimmedNonEmptyString)).annotate({
    description: "Recipient email addresses.",
  }),
  cc: Schema.optional(Schema.Array(TrimmedNonEmptyString)).annotate({
    description: "CC email addresses. Pass [] with draftId to clear CC.",
  }),
  subject: Schema.optional(Schema.String).annotate({
    description:
      "Email subject (required for a new email; optional on replies or existing draftId).",
  }),
  text: Schema.optional(Schema.String).annotate({
    description: "Plain-text email body (required for a new draft; optional to open draftId).",
  }),
  replyToMessageId: Schema.optional(TrimmedNonEmptyString).annotate({
    description: "Gmail message ID to reply to (sets In-Reply-To, References, and thread).",
  }),
  threadId: Schema.optional(TrimmedNonEmptyString).annotate({
    description: "Gmail thread ID to reply within.",
  }),
  replyAll: Schema.optional(Schema.Boolean).annotate({
    description: "Populate reply-all recipients from the replied message when `to` is omitted.",
  }),
  quote: Schema.optional(Schema.Boolean).annotate({
    description: "Include the quoted original message below the reply body.",
  }),
  from: Schema.optional(TrimmedNonEmptyString).annotate({
    description: "Verified send-as alias inside `account`.",
  }),
  autoFromAddressedAlias: Schema.optional(Schema.Boolean).annotate({
    description: "Reply from the verified send-as alias addressed by the original message.",
  }),
  attachments: CommaDraftInput.fields.attachments,
  context: CommaDraftInput.fields.context,
  title: CommaDraftInput.fields.title,
  gist: gist.annotate({ description: "See t3_comma_draft" }),
  topic,
  requestId: CommaDraftInput.fields.requestId,
  wakeOnSend: CommaDraftInput.fields.wakeOnSend,
});

export const GmailDraftResult = Schema.Struct({
  draftId: Schema.String,
  account: Schema.String,
  threadId: Schema.optional(Schema.String),
  to: Schema.Array(Schema.String),
  cc: Schema.Array(Schema.String),
  subject: Schema.String,
  card: Schema.Boolean,
  requestId: Schema.optional(Schema.String),
  note: Schema.String,
});

export const CommaDraftToolkit = Toolkit.make(
  Tool.make("t3_comma_draft", {
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [
      CommaDrafts.CommaDrafts,
      McpInvocationContext.McpInvocationContext,
      ThreadManagementService.ThreadManagementService,
    ],
    description:
      "Prepare an iMessage, SMS, or Slack draft in Comma for the user to edit and send. For iMessage/SMS, works for existing chats or a phone number or email with no thread yet (Send starts a new thread). Slack requires an existing conversation id. For email, use t3_gmail_draft. Never pass a bare name. Include context so they can review it independently in T3 Inbox. Without a thread card it waits in Comma Drafts. Nothing is sent.",
    parameters: CommaDraftInput,
    success: CommaDraftResult,
  }).annotate(Tool.Destructive, false),
  Tool.make("t3_gmail_draft", {
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [
      CommaDrafts.CommaDrafts,
      McpInvocationContext.McpInvocationContext,
      ThreadManagementService.ThreadManagementService,
    ],
    description:
      "Create, update, or open a Gmail draft via gog and show an editable email card (To, Cc, Subject, Body) in this thread's Inbox. Works for brand-new emails, replies to a chosen message, or existing Gmail drafts, in any active run. Nothing is sent.",
    parameters: GmailDraftInput,
    success: GmailDraftResult,
  }).annotate(Tool.Destructive, false),
  Tool.make("t3_comma_register", {
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [
      CommaDrafts.CommaDrafts,
      McpInvocationContext.McpInvocationContext,
      ThreadManagementService.ThreadManagementService,
    ],
    description:
      "Show an existing Comma agent draft in this thread's Inbox without rewriting or sending it. Use the exact saved updatedAt in milliseconds and recipient address as displayed by Comma. On mismatch stop. Never retry with t3_comma_draft.",
    parameters: Schema.Struct({
      conversationId: TrimmedNonEmptyString,
      draftId: TrimmedNonEmptyString,
      updatedAt: Schema.Int.check(Schema.isGreaterThan(0)),
      recipientAddress: TrimmedNonEmptyString,
      context: CommaDraftInput.fields.context,
      title: CommaDraftInput.fields.title,
      wakeOnSend: CommaDraftInput.fields.wakeOnSend,
    }),
    success: CommaDraftResult,
  })
    .annotate(Tool.Destructive, false)
    .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients),
);
