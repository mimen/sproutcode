// fork: comma-drafts. Shared address parsing, validation, and display helpers for editable email
// draft cards across web, desktop, and mobile.
import type { ForkCommaDraftPlatform } from "@t3tools/contracts/forkCommaDrafts";

const SIMPLE_EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;
const NAMED_EMAIL_RE = /^([^<>]+?)\s*<\s*([^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,})\s*>$/;

export interface EmailAddressParseResult {
  readonly addresses: readonly string[];
  readonly invalid: readonly string[];
}

export type EmailRecipientValidation =
  | {
      readonly ok: true;
      readonly to: readonly string[];
      readonly cc: readonly string[];
    }
  | {
      readonly ok: false;
      readonly reason: "empty_to" | "invalid_to" | "invalid_cc";
      readonly invalid: readonly string[];
      readonly to: readonly string[];
      readonly cc: readonly string[];
    };

export interface EmailDraftLinkInfo {
  readonly url: string;
  readonly kind: "gmail" | "comma";
  readonly isThread?: boolean;
  readonly customLabel?: string;
}

/** Sending account for a Gmail draft card, falling back to its conversationId or Gmail URL. */
export function emailDraftFromAccount(item: {
  readonly fromAccount?: string | undefined;
  readonly conversationId?: string | undefined;
  readonly url?: string | undefined;
}): string | null {
  const explicit = item.fromAccount?.trim();
  if (explicit) return explicit;
  const cid = item.conversationId?.trim();
  if (cid && cid.startsWith("gmail:")) {
    const rest = cid.slice("gmail:".length);
    const colon = rest.indexOf(":");
    if (colon > 0) return rest.slice(0, colon).trim() || null;
  }
  const rawUrl = item.url?.trim();
  if (rawUrl && isGmailExternalUrl(rawUrl)) {
    try {
      const authuser = new URL(rawUrl).searchParams.get("authuser")?.trim();
      if (authuser && authuser.includes("@")) return authuser;
    } catch {
      // ignore invalid URL
    }
  }
  return null;
}

/** Whether a draft card exposes editable email headers (To, Cc, Subject) rather than fixed Comma recipients. */
export function isEditableEmailDraft(item: {
  readonly platform: ForkCommaDraftPlatform;
  readonly to?: readonly string[] | undefined;
}): boolean {
  return item.platform === "gmail" && item.to !== undefined;
}

/** Whether the card should skip conversation history lookups (e.g. standalone direct Gmail drafts). */
export function shouldSkipCommaConversation(item: {
  readonly platform: ForkCommaDraftPlatform;
  readonly conversationId: string;
  readonly to?: readonly string[] | undefined;
  readonly gmailThreadId?: string | undefined;
  readonly url: string;
}): boolean {
  if (item.conversationId.startsWith("gmail:")) return item.gmailThreadId === undefined;
  if (isEditableEmailDraft(item) && isGmailExternalUrl(item.url)) {
    return item.gmailThreadId === undefined;
  }
  return false;
}

export function formatEmailAddressList(addresses: readonly string[] | undefined): string {
  if (!addresses || addresses.length === 0) return "";
  return addresses.join(", ");
}

/**
 * Splits a comma-, semicolon-, or newline-separated recipient field into normalized address entries.
 * Supports bare `user@domain.com` and `Display Name <user@domain.com>`.
 */
export function parseEmailAddressList(raw: string): EmailAddressParseResult {
  const addresses: string[] = [];
  const invalid: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const trimmed = part.trim();
    if (trimmed === "") continue;
    if (SIMPLE_EMAIL_RE.test(trimmed)) {
      addresses.push(trimmed);
      continue;
    }
    const named = NAMED_EMAIL_RE.exec(trimmed);
    if (named) {
      const displayName = named[1]!
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .trim();
      const email = named[2]!;
      addresses.push(displayName ? `${displayName} <${email}>` : email);
      continue;
    }
    invalid.push(trimmed);
  }
  return { addresses, invalid };
}

export function validateEmailDraftRecipients(
  toText: string,
  ccText: string,
): EmailRecipientValidation {
  const parsedTo = parseEmailAddressList(toText);
  const parsedCc = parseEmailAddressList(ccText);
  if (parsedTo.invalid.length > 0) {
    return {
      ok: false,
      reason: "invalid_to",
      invalid: parsedTo.invalid,
      to: parsedTo.addresses,
      cc: parsedCc.addresses,
    };
  }
  if (parsedTo.addresses.length === 0) {
    return {
      ok: false,
      reason: "empty_to",
      invalid: [],
      to: [],
      cc: parsedCc.addresses,
    };
  }
  if (parsedCc.invalid.length > 0) {
    return {
      ok: false,
      reason: "invalid_cc",
      invalid: parsedCc.invalid,
      to: parsedTo.addresses,
      cc: parsedCc.addresses,
    };
  }
  return { ok: true, to: parsedTo.addresses, cc: parsedCc.addresses };
}

const normalizeAddressEntry = (entry: string) => entry.trim().replace(/\s+/g, " ").toLowerCase();

export function emailAddressListsEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  return left.every(
    (entry, index) => normalizeAddressEntry(entry) === normalizeAddressEntry(right[index]!),
  );
}

function isGmailExternalUrl(url: string): boolean {
  return /^https:\/\/mail\.google\.com\//i.test(url.trim());
}

export function emailDraftLinkInfo(item: {
  readonly url: string;
  readonly externalLabel?: string | undefined;
  readonly fromAccount?: string | undefined;
  readonly conversationId?: string | undefined;
  readonly gmailThreadId?: string | undefined;
}): EmailDraftLinkInfo | null {
  const customLabel = item.externalLabel?.trim() || undefined;
  const threadId = item.gmailThreadId?.trim();
  const account = emailDraftFromAccount(item);
  if (threadId && account) {
    return {
      url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(account)}#all/${encodeURIComponent(threadId)}`,
      kind: "gmail",
      isThread: true,
      ...(customLabel ? { customLabel } : {}),
    };
  }
  const url = item.url.trim();
  if (url === "") return null;
  const kind =
    isGmailExternalUrl(url) || (customLabel !== undefined && /\bgmail\b/i.test(customLabel))
      ? "gmail"
      : "comma";
  const isThread = kind === "gmail" && /#(all|inbox)\/[^/?#]+/i.test(url);
  return {
    url,
    kind,
    ...(isThread ? { isThread: true } : {}),
    ...(customLabel ? { customLabel } : {}),
  };
}

/** Concise target label for the Send button on an editable email card so it never shows a stale name. */
export function emailDraftSendTarget(addresses: readonly string[]): string | null {
  if (addresses.length === 0) return null;
  if (addresses.length > 1) return `${addresses.length} recipients`;
  const only = addresses[0]!;
  const named = NAMED_EMAIL_RE.exec(only);
  if (named)
    return (
      named[1]!
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .trim() || named[2]!
    );
  return only;
}
