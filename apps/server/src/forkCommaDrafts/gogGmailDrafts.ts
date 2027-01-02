// fork: comma-drafts. Gmail draft backend backed by the local `gog` CLI / Mini broker.
// Handles creating, opening, updating, sending, deleting, and reading thread history for Gmail
// drafts without touching Comma.
import {
  ForkCommaDraftError,
  type ForkCommaDraftHistoryResult,
  type ForkCommaDraftMessage,
} from "@t3tools/contracts/forkCommaDrafts";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ProcessRunner from "../processRunner.ts";

const GOG_PREFIX = "gmail:";
const SIMPLE_EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;
const NAMED_EMAIL_RE = /^([^<>]+?)\s*<\s*([^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,})\s*>$/;

export interface GogGmailDraftSnapshot {
  readonly account: string;
  readonly draftId: string;
  readonly messageId: string;
  readonly threadId: string;
  /** Set when the draft replies on an existing thread rather than starting a brand-new email. */
  readonly gmailThreadId?: string | undefined;
  readonly internalDateMs: number;
  readonly fromAccount: string;
  readonly to: ReadonlyArray<string>;
  readonly cc: ReadonlyArray<string>;
  readonly subject: string;
  readonly text: string;
  readonly attachments: ReadonlyArray<string>;
  readonly url: string;
}

export interface GogCreateDraftInput {
  readonly account: string;
  readonly to?: ReadonlyArray<string> | undefined;
  readonly cc?: ReadonlyArray<string> | undefined;
  readonly subject?: string | undefined;
  readonly text: string;
  readonly replyToMessageId?: string | undefined;
  readonly threadId?: string | undefined;
  readonly replyAll?: boolean | undefined;
  readonly quote?: boolean | undefined;
  readonly from?: string | undefined;
  readonly autoFromAddressedAlias?: boolean | undefined;
  readonly attachments?: ReadonlyArray<string> | undefined;
}

export interface GogUpdateDraftInput {
  readonly account: string;
  readonly draftId: string;
  readonly to?: ReadonlyArray<string> | undefined;
  readonly cc?: ReadonlyArray<string> | undefined;
  readonly subject: string;
  readonly text: string;
  readonly replyToMessageId?: string | undefined;
  readonly threadId?: string | undefined;
  readonly replyAll?: boolean | undefined;
  readonly quote?: boolean | undefined;
  readonly from?: string | undefined;
  readonly autoFromAddressedAlias?: boolean | undefined;
  readonly attachments?: ReadonlyArray<string> | undefined;
}

export interface GogGmailClient {
  readonly getDraft: (
    account: string,
    draftId: string,
  ) => Effect.Effect<GogGmailDraftSnapshot | "gone", ForkCommaDraftError>;
  readonly createDraft: (
    input: GogCreateDraftInput,
  ) => Effect.Effect<GogGmailDraftSnapshot, ForkCommaDraftError>;
  readonly updateDraft: (
    input: GogUpdateDraftInput,
  ) => Effect.Effect<GogGmailDraftSnapshot | "gone", ForkCommaDraftError>;
  readonly sendDraft: (
    account: string,
    draftId: string,
  ) => Effect.Effect<
    { readonly messageId?: string; readonly threadId?: string },
    ForkCommaDraftError
  >;
  readonly deleteDraft: (
    account: string,
    draftId: string,
  ) => Effect.Effect<"deleted" | "gone", ForkCommaDraftError>;
  readonly threadHistory: (
    account: string,
    threadId: string,
  ) => Effect.Effect<ForkCommaDraftHistoryResult, ForkCommaDraftError>;
}

export function isGogGmailConversationId(conversationId: string): boolean {
  return conversationId.startsWith(GOG_PREFIX);
}

export function gogGmailConversationId(account: string, draftId: string): string {
  return `${GOG_PREFIX}${account.trim().toLowerCase()}:${draftId}`;
}

export function parseGogGmailConversationId(
  conversationId: string,
): { readonly account: string; readonly draftId: string } | undefined {
  if (!conversationId.startsWith(GOG_PREFIX)) return undefined;
  const rest = conversationId.slice(GOG_PREFIX.length);
  const colon = rest.indexOf(":");
  if (colon <= 0 || colon === rest.length - 1) return undefined;
  return { account: rest.slice(0, colon), draftId: rest.slice(colon + 1) };
}

function gmailDraftWebUrl(account: string, messageId: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#drafts/${encodeURIComponent(messageId)}`;
}

export function gmailThreadWebUrl(account: string, threadId: string): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#all/${encodeURIComponent(threadId)}`;
}

/** Splits an RFC 5322 To/Cc header without breaking on commas inside quoted display names. */
export function parseGmailAddressHeader(raw: string | undefined): Array<string> {
  if (!raw || raw.trim() === "") return [];
  const entries: Array<string> = [];
  let current = "";
  let inQuotes = false;
  let escaped = false;
  for (const ch of raw) {
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\" && inQuotes) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
      continue;
    }
    if (ch === "," && !inQuotes) {
      const normalized = normalizeGmailAddress(current);
      if (normalized) entries.push(normalized);
      current = "";
      continue;
    }
    current += ch;
  }
  const tail = normalizeGmailAddress(current);
  if (tail) entries.push(tail);
  return entries;
}

function normalizeGmailAddress(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  if (SIMPLE_EMAIL_RE.test(trimmed)) return trimmed;
  const named = NAMED_EMAIL_RE.exec(trimmed);
  if (named) {
    const email = named[2]!;
    const displayName = named[1]!
      .trim()
      .replace(/^"(.*)"$/, "$1")
      .replace(/,/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return displayName ? `${displayName} <${email}>` : email;
  }
  return trimmed;
}

function extractBareEmail(address: string): string {
  const named = NAMED_EMAIL_RE.exec(address.trim());
  return (named ? named[2]! : address.trim()).toLowerCase();
}

export function recipientSummary(to: ReadonlyArray<string>): {
  readonly recipientName: string;
  readonly recipientAddress: string;
} {
  if (to.length === 0) return { recipientName: "Email draft", recipientAddress: "" };
  const first = to[0]!.trim();
  const named = NAMED_EMAIL_RE.exec(first);
  const firstLabel = named
    ? named[1]!
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .trim() || named[2]!
    : first;
  const recipientAddress = named ? named[2]! : first;
  const recipientName = to.length > 1 ? `${firstLabel} +${to.length - 1}` : firstLabel;
  return { recipientName, recipientAddress };
}

export function normalizeRecipientList(
  addresses: ReadonlyArray<string> | undefined,
): Array<string> {
  if (!addresses) return [];
  const out: Array<string> = [];
  for (const entry of addresses) {
    for (const parsed of parseGmailAddressHeader(entry)) {
      out.push(parsed);
    }
  }
  return out;
}

function formatGogRecipientFlag(addresses: ReadonlyArray<string>): string {
  return addresses
    .map((entry) => normalizeGmailAddress(entry))
    .filter((entry): entry is string => entry !== undefined)
    .join(", ");
}

interface GmailPayloadPart {
  readonly mimeType?: string | undefined;
  readonly filename?: string | undefined;
  readonly headers?: ReadonlyArray<{ readonly name: string; readonly value: string }> | undefined;
  readonly body?:
    | { readonly data?: string | undefined; readonly size?: number | undefined }
    | undefined;
  readonly parts?: ReadonlyArray<GmailPayloadPart> | undefined;
}

const GmailHeaderSchema = Schema.Struct({
  name: Schema.String,
  value: Schema.String,
});

const GmailPayloadSchema: Schema.Codec<GmailPayloadPart> = Schema.suspend(() =>
  Schema.Struct({
    mimeType: Schema.optional(Schema.String),
    filename: Schema.optional(Schema.String),
    headers: Schema.optional(Schema.Array(GmailHeaderSchema)),
    body: Schema.optional(
      Schema.Struct({
        data: Schema.optional(Schema.String),
        size: Schema.optional(Schema.Number),
      }),
    ),
    parts: Schema.optional(Schema.Array(GmailPayloadSchema)),
  }),
);

const GmailMessageSchema = Schema.Struct({
  id: Schema.String,
  threadId: Schema.optional(Schema.String),
  internalDate: Schema.optional(Schema.String),
  labelIds: Schema.optional(Schema.Array(Schema.String)),
  snippet: Schema.optional(Schema.String),
  payload: Schema.optional(GmailPayloadSchema),
});

const decodeDraftGet = Schema.decodeUnknownEffect(
  Schema.Struct({
    draft: Schema.Struct({
      id: Schema.String,
      message: GmailMessageSchema,
    }),
  }),
);

const decodeDraftMutation = Schema.decodeUnknownEffect(
  Schema.Struct({
    draftId: Schema.String,
    threadId: Schema.optional(Schema.String),
    message: Schema.optional(
      Schema.Struct({
        id: Schema.optional(Schema.String),
        threadId: Schema.optional(Schema.String),
      }),
    ),
  }),
);

const decodeDraftSend = Schema.decodeUnknownEffect(
  Schema.Struct({
    messageId: Schema.optional(Schema.String),
    threadId: Schema.optional(Schema.String),
    id: Schema.optional(Schema.String),
  }),
);

const decodeMessageGet = Schema.decodeUnknownEffect(
  Schema.Struct({
    message: Schema.optional(GmailMessageSchema),
    headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    payload: Schema.optional(GmailPayloadSchema),
  }),
);

const decodeThreadGet = Schema.decodeUnknownEffect(
  Schema.Struct({
    thread: Schema.Struct({
      id: Schema.String,
      messages: Schema.optional(Schema.Array(GmailMessageSchema)),
    }),
  }),
);

const decodeGogError = Schema.decodeUnknownOption(
  Schema.Struct({
    error: Schema.Struct({
      class: Schema.optional(Schema.String),
      code: Schema.optional(Schema.Number),
      message: Schema.optional(Schema.String),
    }),
  }),
);

function getHeader(payload: GmailPayloadPart | undefined, name: string): string | undefined {
  const lower = name.toLowerCase();
  return payload?.headers?.find((header) => header.name.toLowerCase() === lower)?.value;
}

function decodeBase64UrlUtf8(data: string): string {
  return Buffer.from(data, "base64url")
    .toString("utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(div|p|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractGmailPlainBody(payload: GmailPayloadPart | undefined): string {
  if (!payload) return "";
  let plain: string | undefined;
  let html: string | undefined;
  const walk = (part: GmailPayloadPart) => {
    const isAttachment = Boolean(part.filename && part.filename.trim() !== "");
    if (!isAttachment && part.body?.data) {
      const mime = (part.mimeType ?? "").toLowerCase();
      if (mime === "text/plain" && plain === undefined) {
        plain = decodeBase64UrlUtf8(part.body.data);
      } else if (mime === "text/html" && html === undefined) {
        html = decodeBase64UrlUtf8(part.body.data);
      }
    }
    if (part.parts) {
      for (const child of part.parts) walk(child);
    }
  };
  walk(payload);
  if (plain !== undefined) return plain.replace(/\n+$/, "");
  if (html !== undefined) return htmlToPlainText(html);
  return "";
}

export function extractGmailAttachments(payload: GmailPayloadPart | undefined): Array<string> {
  if (!payload) return [];
  const names: Array<string> = [];
  const walk = (part: GmailPayloadPart) => {
    const filename = part.filename?.trim();
    if (filename) names.push(filename);
    if (part.parts) {
      for (const child of part.parts) walk(child);
    }
  };
  walk(payload);
  return names;
}

function parseGogJsonError(stdout: string, stderr: string) {
  for (const text of [stdout, stderr]) {
    const trimmed = text.trim();
    if (!trimmed) continue;
    const start = trimmed.lastIndexOf('{"error"');
    const candidate = start >= 0 ? trimmed.slice(start) : trimmed;
    try {
      const parsed: unknown = JSON.parse(candidate);
      const decoded = decodeGogError(parsed);
      if (decoded._tag === "Some") return decoded.value.error;
    } catch {
      // ignore non-JSON output
    }
  }
  return undefined;
}

function gmailAuthError(account: string): ForkCommaDraftError {
  const message = `Gmail sign-in expired or is missing for ${account}. Re-authorize it in gog on the Mac Mini.`;
  return new ForkCommaDraftError({
    reason: "not_configured",
    detail: message,
    summary: message,
  });
}

function gmailFailedError(detail: string): ForkCommaDraftError {
  return new ForkCommaDraftError({
    reason: "comma_failed",
    detail,
    summary: detail,
  });
}

function classifyGogFailure(
  account: string,
  code: number | null,
  stdout: string,
  stderr: string,
): "not_found" | ForkCommaDraftError {
  const structured = parseGogJsonError(stdout, stderr);
  const combined = `${structured?.message ?? ""}\n${stderr}\n${stdout}`;
  if (
    structured?.class === "not_found" ||
    code === 5 ||
    /404\s+notFound|requested entity was not found/i.test(combined)
  ) {
    return "not_found";
  }
  if (
    structured?.class === "auth_required" ||
    code === 4 ||
    /no auth for gmail|invalid_grant|token has been expired|token expired|invalid credentials|401\s+unauthenticated|re-?auth/i.test(
      combined,
    )
  ) {
    return gmailAuthError(account);
  }
  if (/rateLimitExceeded|userRateLimitExceeded|429/i.test(combined)) {
    return gmailFailedError(`Gmail rate-limited ${account}. Try again in a moment.`);
  }
  const firstLine = (
    structured?.message ??
    stderr.trim().split("\n").pop() ??
    `exit ${code ?? "?"}`
  )
    .split("\n")[0]!
    .trim();
  const safeLine = firstLine.replace(/ya29\.[A-Za-z0-9._-]+/g, "[redacted]");
  return gmailFailedError(`Gmail did not accept the change (${safeLine}).`);
}

const decodeJsonUnknown = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));

function parseInternalDate(raw: string | undefined, fallbackMs: number): number {
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackMs;
}

export const makeGogGmailClient = Effect.fn("GogGmailDrafts.make")(function* (options?: {
  readonly gogCommand?: string | undefined;
}) {
  const processes = yield* ProcessRunner.ProcessRunner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const nowMillis = Effect.map(DateTime.now, DateTime.toEpochMillis);

  const resolveCommand = Effect.fn("GogGmailDrafts.resolveCommand")(function* () {
    if (options?.gogCommand) return options.gogCommand;
    const home = yield* Config.option(Config.String("HOME")).pipe(
      Effect.orElseSucceed(() => Option.none<string>()),
    );
    if (Option.isSome(home) && home.value) {
      const localBroker = path.join(home.value, ".local", "bin", "gog");
      const exists = yield* fileSystem.access(localBroker).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (exists) return localBroker;
    }
    return "gog";
  });

  const runGogJson = Effect.fn("GogGmailDrafts.run")(function* (
    account: string,
    args: ReadonlyArray<string>,
  ) {
    const command = yield* resolveCommand();
    const output = yield* processes
      .run({
        command,
        args: [...args, "-a", account, "-j", "--no-input"],
        timeout: "30 seconds",
      })
      .pipe(
        Effect.mapError((error) =>
          gmailFailedError(
            error._tag === "ProcessTimeoutError"
              ? `Gmail (${account}) did not answer in time. Try again.`
              : "The gog command could not run on this host.",
          ),
        ),
      );
    if (output.code !== 0) {
      const classified = classifyGogFailure(account, output.code, output.stdout, output.stderr);
      if (classified === "not_found") return "not_found" as const;
      return yield* classified;
    }
    const trimmed = output.stdout.trim();
    if (!trimmed) return {} as unknown;
    return yield* decodeJsonUnknown(trimmed).pipe(
      Effect.mapError(() => gmailFailedError("Unexpected non-JSON answer from gog.")),
    );
  });

  const getDraft: GogGmailClient["getDraft"] = Effect.fn("GogGmailDrafts.getDraft")(function* (
    account: string,
    draftId: string,
  ) {
    const raw = yield* runGogJson(account, ["gmail", "drafts", "get", draftId, "--format=full"]);
    if (raw === "not_found") return "gone" as const;
    const { draft } = yield* decodeDraftGet(raw).pipe(
      Effect.mapError(() => gmailFailedError("Unexpected Gmail draft response from gog.")),
    );
    const payload = draft.message.payload;
    const to = parseGmailAddressHeader(getHeader(payload, "To"));
    const cc = parseGmailAddressHeader(getHeader(payload, "Cc"));
    const fromHeader = getHeader(payload, "From");
    const fromAccount = fromHeader ? extractBareEmail(fromHeader) : account.trim().toLowerCase();
    const subject = getHeader(payload, "Subject") ?? "";
    const inReplyTo = getHeader(payload, "In-Reply-To");
    const references = getHeader(payload, "References");
    const threadId = draft.message.threadId ?? draft.message.id;
    const isReply = Boolean((inReplyTo && inReplyTo.trim()) || (references && references.trim()));
    return {
      account: account.trim().toLowerCase(),
      draftId: draft.id,
      messageId: draft.message.id,
      threadId,
      ...(isReply ? { gmailThreadId: threadId } : {}),
      internalDateMs: parseInternalDate(draft.message.internalDate, yield* nowMillis),
      fromAccount,
      to,
      cc,
      subject,
      text: extractGmailPlainBody(payload),
      attachments: extractGmailAttachments(payload),
      url: gmailDraftWebUrl(account.trim().toLowerCase(), draft.message.id),
    };
  });

  const readReplySubject = Effect.fn("GogGmailDrafts.readReplySubject")(function* (
    account: string,
    replyToMessageId: string,
  ) {
    const raw = yield* runGogJson(account, [
      "gmail",
      "get",
      replyToMessageId,
      "--format=metadata",
      "--headers=Subject",
    ]);
    if (raw === "not_found") return undefined;
    const decoded = yield* decodeMessageGet(raw).pipe(Effect.orElseSucceed(() => undefined));
    const subject =
      decoded?.headers?.Subject ??
      decoded?.headers?.subject ??
      getHeader(decoded?.message?.payload ?? decoded?.payload, "Subject");
    if (!subject || !subject.trim()) return undefined;
    return /^re:/i.test(subject.trim()) ? subject.trim() : `Re: ${subject.trim()}`;
  });

  const createDraft: GogGmailClient["createDraft"] = Effect.fn("GogGmailDrafts.createDraft")(
    function* (input: GogCreateDraftInput) {
      const account = input.account.trim().toLowerCase();
      const toList = normalizeRecipientList(input.to);
      const ccList = normalizeRecipientList(input.cc);
      const isReply = Boolean(input.replyToMessageId || input.threadId);
      if (toList.length === 0 && !input.replyAll) {
        return yield* gmailFailedError(
          "Add at least one recipient in `to` (or pass `replyAll: true` on a reply).",
        );
      }
      let subject = input.subject?.trim();
      if (!subject && input.replyToMessageId) {
        subject = yield* readReplySubject(account, input.replyToMessageId);
      }
      if (!subject) {
        return yield* gmailFailedError("Pass a `subject` for the Gmail draft.");
      }
      const args: Array<string> = [
        "gmail",
        "drafts",
        "create",
        "--subject",
        subject,
        "--body",
        input.text,
        "--html-from-text",
      ];
      if (toList.length > 0) args.push("--to", formatGogRecipientFlag(toList));
      if (ccList.length > 0) args.push("--cc", formatGogRecipientFlag(ccList));
      if (input.replyToMessageId) args.push("--reply-to-message-id", input.replyToMessageId);
      else if (input.threadId) args.push("--thread-id", input.threadId);
      if (input.replyAll) args.push("--reply-all");
      if (input.quote) args.push("--quote");
      if (input.from) args.push("--from", input.from);
      if (input.autoFromAddressedAlias) args.push("--auto-from-addressed-alias");
      for (const file of input.attachments ?? []) {
        args.push("--attach", file);
      }
      const raw = yield* runGogJson(account, args);
      if (raw === "not_found") {
        return yield* gmailFailedError("The Gmail message or thread to reply to was not found.");
      }
      const created = yield* decodeDraftMutation(raw).pipe(
        Effect.mapError(() => gmailFailedError("Unexpected Gmail draft create response from gog.")),
      );
      const snapshot = yield* getDraft(account, created.draftId);
      if (snapshot === "gone") {
        return yield* gmailFailedError("The new Gmail draft disappeared before it could be read.");
      }
      return isReply && !snapshot.gmailThreadId
        ? { ...snapshot, gmailThreadId: snapshot.threadId }
        : snapshot;
    },
  );

  const updateDraft: GogGmailClient["updateDraft"] = Effect.fn("GogGmailDrafts.updateDraft")(
    function* (input: GogUpdateDraftInput) {
      const account = input.account.trim().toLowerCase();
      const isReply = Boolean(input.replyToMessageId || input.threadId);
      let subject = input.subject.trim();
      if (!subject && input.replyToMessageId) {
        subject = (yield* readReplySubject(account, input.replyToMessageId)) ?? "";
      }
      const args: Array<string> = [
        "gmail",
        "drafts",
        "update",
        input.draftId,
        "--subject",
        subject,
        "--body",
        input.text,
        "--html-from-text",
      ];
      if (input.to !== undefined) {
        const toList = normalizeRecipientList(input.to);
        if (toList.length === 0 && !input.replyAll) {
          return yield* gmailFailedError("Add at least one recipient in `to`.");
        }
        if (toList.length > 0) {
          args.push("--to", formatGogRecipientFlag(toList));
        }
      }
      if (input.cc !== undefined) {
        const ccList = normalizeRecipientList(input.cc);
        args.push("--cc", formatGogRecipientFlag(ccList));
      }
      if (input.replyToMessageId) args.push("--reply-to-message-id", input.replyToMessageId);
      else if (input.threadId) args.push("--thread-id", input.threadId);
      if (input.replyAll) args.push("--reply-all");
      if (input.quote) args.push("--quote");
      if (input.from) args.push("--from", input.from);
      if (input.autoFromAddressedAlias) args.push("--auto-from-addressed-alias");
      for (const file of input.attachments ?? []) {
        args.push("--attach", file);
      }
      const raw = yield* runGogJson(account, args);
      if (raw === "not_found") return "gone" as const;
      yield* decodeDraftMutation(raw).pipe(
        Effect.mapError(() => gmailFailedError("Unexpected Gmail draft update response from gog.")),
      );
      const snapshot = yield* getDraft(account, input.draftId);
      if (snapshot === "gone") return "gone" as const;
      return isReply && !snapshot.gmailThreadId
        ? { ...snapshot, gmailThreadId: snapshot.threadId }
        : snapshot;
    },
  );

  const sendDraft: GogGmailClient["sendDraft"] = Effect.fn("GogGmailDrafts.sendDraft")(function* (
    account: string,
    draftId: string,
  ) {
    const raw = yield* runGogJson(account.trim().toLowerCase(), [
      "gmail",
      "drafts",
      "send",
      draftId,
    ]);
    if (raw === "not_found") {
      return yield* new ForkCommaDraftError({
        reason: "not_found",
        summary: "This Gmail draft no longer exists.",
      });
    }
    const sent = yield* decodeDraftSend(raw).pipe(
      Effect.orElseSucceed(
        (): typeof decodeDraftSend extends (
          i: unknown,
        ) => Effect.Effect<infer A, infer _E, infer _R>
          ? A
          : never => ({}),
      ),
    );
    const messageId = sent.messageId ?? sent.id;
    return {
      ...(messageId ? { messageId } : {}),
      ...(sent.threadId ? { threadId: sent.threadId } : {}),
    };
  });

  const deleteDraft: GogGmailClient["deleteDraft"] = Effect.fn("GogGmailDrafts.deleteDraft")(
    function* (account: string, draftId: string) {
      const raw = yield* runGogJson(account.trim().toLowerCase(), [
        "gmail",
        "drafts",
        "delete",
        draftId,
        "-y",
      ]);
      return raw === "not_found" ? ("gone" as const) : ("deleted" as const);
    },
  );

  const threadHistory: GogGmailClient["threadHistory"] = Effect.fn("GogGmailDrafts.threadHistory")(
    function* (account: string, threadId: string) {
      const normalizedAccount = account.trim().toLowerCase();
      const raw = yield* runGogJson(normalizedAccount, ["gmail", "thread", "get", threadId]);
      if (raw === "not_found") return { messages: [] };
      const { thread } = yield* decodeThreadGet(raw).pipe(
        Effect.mapError(() => gmailFailedError("Unexpected Gmail thread response from gog.")),
      );
      const messages: Array<ForkCommaDraftMessage> = [];
      const fallbackMs = yield* nowMillis;
      for (const message of thread.messages ?? []) {
        if (message.labelIds?.includes("DRAFT")) continue;
        const fromHeader = getHeader(message.payload, "From") ?? "";
        const fromEmail = extractBareEmail(fromHeader);
        const named = NAMED_EMAIL_RE.exec(fromHeader.trim());
        const sender = named
          ? named[1]!
              .trim()
              .replace(/^"(.*)"$/, "$1")
              .trim() || named[2]!
          : fromHeader.trim() || "Unknown";
        const body = extractGmailPlainBody(message.payload) || message.snippet?.trim() || "";
        messages.push({
          id: message.id,
          text: body,
          sender,
          isFromMe: fromEmail === normalizedAccount,
          sentAt: parseInternalDate(message.internalDate, fallbackMs),
          attachments: extractGmailAttachments(message.payload),
        });
      }
      return { messages };
    },
  );

  return {
    getDraft,
    createDraft,
    updateDraft,
    sendDraft,
    deleteDraft,
    threadHistory,
  } satisfies GogGmailClient;
});
