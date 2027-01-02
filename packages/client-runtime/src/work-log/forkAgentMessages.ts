// fork: agent-messages. What agents send each other in a thread, and which rows each filter keeps.
import type { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { isThreadMoveMessage } from "@t3tools/contracts/orchestratorMcp";
import { resolveT3McpToolId } from "@t3tools/shared/t3McpToolPresentation";
import { FORK_PRESSED_HEADING } from "@t3tools/contracts/forkInvite";
import * as DateTime from "effect/DateTime";

import { messageSenderReference } from "../threadOrigin.ts";
import { resolveUserMessagePresentation } from "../userMessage.ts";
import { isForkProminentItem } from "./forkThreadFeedHooks.ts";
import { threadActionReference } from "./itemDetail.ts";

export interface ForkAgentPeer {
  /** One agent keeps one key through a rename. */
  readonly key: string;
  /** Null when the message does not say which thread sent it. */
  readonly ref: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId } | null;
  /** Its title when it wrote, for a client that cannot read that thread. */
  readonly title: string | null;
}

export interface ForkAgentMessage {
  readonly itemId: OrchestrationV2TurnItem["id"];
  /** The message in this thread, for one that came in. */
  readonly messageId: string | null;
  readonly direction: "in" | "out";
  readonly peer: ForkAgentPeer;
  readonly text: string;
  readonly at: string;
  readonly runId: RunId | null;
  readonly failed: boolean;
  /** Files that came with it. */
  readonly attachments?: ReadonlyArray<ChatAttachment>;
}

export type ForkAgentFilter =
  | { readonly show: "everything" }
  | { readonly show: "me" }
  /** `only` is a peer's key. */
  | { readonly show: "agents"; readonly only: string | null };

const INBOX_REPLY = /^\[Inbox reply · (.+?)(?: · v\d+ · [^\n]*)?\]\n([\s\S]*)$/;

/** The user's reply to an Inbox item, without the label only its agent needs. */
export function forkInboxReplyParts(message: {
  readonly text: string;
  readonly createdBy?: string | undefined;
}): { readonly title: string; readonly words: string } | null {
  if (message.createdBy !== "user") return null;
  const match = INBOX_REPLY.exec(message.text);
  return match ? { title: match[1]!, words: match[2]!.split(FORK_PRESSED_HEADING)[0]! } : null;
}

const record = (value: unknown): Readonly<Record<string, unknown>> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined;

const isSend = (item: OrchestrationV2TurnItem) =>
  item.type === "dynamic_tool" && resolveT3McpToolId(item.toolName) === "t3_thread_send";

function readAgentMessage(
  item: OrchestrationV2TurnItem,
  environmentId: EnvironmentId,
): ForkAgentMessage | null {
  const shared = {
    itemId: item.id,
    at: item.startedAt === null ? "" : DateTime.formatIso(item.startedAt),
    runId: item.runId,
  };
  const peer = (ref: ForkAgentPeer["ref"], title: string | null): ForkAgentPeer => ({
    key: ref === null ? "" : `${ref.environmentId}\n${ref.threadId}`,
    ref,
    title,
  });
  if (item.type === "user_message") {
    // A provider's own notices are written as an agent too, but nobody sent them. Nor did anyone
    // send the message a thread starts with after a move, which clients draw as a divider.
    if (
      isThreadMoveMessage({ id: item.messageId, linkedSender: item.linkedSender }) ||
      item.creationSource !== "mcp" ||
      resolveUserMessagePresentation({ ...item, role: "user" }).attribution !== "agent"
    )
      return null;
    const sender = messageSenderReference(item);
    return {
      ...shared,
      messageId: item.messageId,
      direction: "in",
      peer: peer(
        sender && {
          environmentId: sender.environmentId ?? environmentId,
          threadId: sender.threadId,
        },
        sender?.title?.trim() || null,
      ),
      text: item.text,
      failed: false,
      ...(item.attachments.length > 0 ? { attachments: item.attachments } : {}),
    };
  }
  if (!isSend(item) || item.type !== "dynamic_tool") return null;
  const input = record(item.input);
  const args = record(input?.args) ?? input;
  const text = typeof args?.message === "string" ? args.message : "";
  // Cut down for the wire, or still being written: the work log shows the call.
  if (text === "") return null;
  const sent = threadActionReference(item, environmentId);
  const threadId = typeof args?.threadId === "string" ? args.threadId.trim() : "";
  const target = typeof args?.environmentId === "string" ? args.environmentId.trim() : "";
  const ref =
    sent !== null
      ? { environmentId: sent.environmentId ?? environmentId, threadId: sent.threadId }
      : threadId === ""
        ? null
        : {
            environmentId: (target || environmentId) as EnvironmentId,
            threadId: threadId as ThreadId,
          };
  return {
    ...shared,
    messageId: null,
    direction: "out",
    peer: peer(ref, null),
    text,
    failed: item.status === "failed",
  };
}

const readMessages = new WeakMap<
  OrchestrationV2TurnItem,
  { readonly environmentId: EnvironmentId; readonly message: ForkAgentMessage | null }
>();

/** What an agent said in this item, or null. The same item gives the same object, so rows stay put. */
export function forkAgentMessageOf(
  item: OrchestrationV2TurnItem,
  environmentId: EnvironmentId,
): ForkAgentMessage | null {
  if (item.type !== "user_message" && item.type !== "dynamic_tool") return null;
  const cached = readMessages.get(item);
  if (cached?.environmentId === environmentId) return cached.message;
  const message = readAgentMessage(item, environmentId);
  readMessages.set(item, { environmentId, message });
  return message;
}

/** Everyone this thread's agent exchanged messages with, the busiest first. */
export function forkAgentPeers(messages: ReadonlyArray<ForkAgentMessage>) {
  const peers = new Map<string, { peer: ForkAgentPeer; count: number }>();
  for (const { peer } of messages) {
    const known = peers.get(peer.key);
    peers.set(peer.key, {
      // The newest title wins.
      peer: peer.title === null && known ? known.peer : peer,
      count: (known?.count ?? 0) + 1,
    });
  }
  return [...peers.values()].sort((left, right) => right.count - left.count);
}

/** How a client's own row reads here. */
export interface ForkRowFacts {
  /** The items it draws. Empty for a fold, a meta line or a status row. */
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
  /** Null keeps the row in every filter, as for "Working" and worktree setup. */
  readonly runId: RunId | null;
  readonly isFold: boolean;
  /** When it happened, as an ISO string. Left out, it is read from the first item. */
  readonly at?: string;
}

export type ForkArrangedRow<Row> =
  | { readonly type: "row"; readonly row: Row }
  | {
      readonly type: "agent";
      readonly message: ForkAgentMessage;
      /** Neighbours with the same agent share one box. */
      readonly first: boolean;
      readonly last: boolean;
    }
  | {
      readonly type: "stretch";
      /** The id to toggle; it stays the same while the stretch grows. */
      readonly id: string;
      readonly peers: ReadonlyArray<ForkAgentPeer>;
      readonly count: number;
      /** `end` is the line that closes an opened stretch from below. */
      readonly state: "closed" | "open" | "end";
    };

type Entry<Row> = { readonly runId: RunId | null } & (
  | { readonly message: ForkAgentMessage }
  | { readonly row: Row; readonly facts: ForkRowFacts }
);

/** A request, an approval or a failure: the user has to see these whatever started the turn. */
const needsUser = (item: OrchestrationV2TurnItem) =>
  isForkProminentItem(item) ||
  item.type === "user_input_request" ||
  item.type === "approval_request" ||
  item.type === "secret_request" ||
  (item.type === "error" && item.status === "failed");

/** The client's rows with each agent message taken out of its bubble or tool call. */
function withAgentMessages<Row>(
  rows: ReadonlyArray<Row>,
  facts: (row: Row) => ForkRowFacts,
  messages: ReadonlyArray<ForkAgentMessage>,
): Entry<Row>[] {
  const byItem = new Map(messages.map((message) => [message.itemId, message]));
  const sent = messages.filter((message) => message.direction === "out");
  const out: Entry<Row>[] = [];
  let next = 0;
  const sendBefore = (at: string) => {
    for (; next < sent.length && sent[next]!.at < at; next += 1)
      out.push({ message: sent[next]!, runId: sent[next]!.runId });
  };
  for (const row of rows) {
    const read = facts(row);
    const first = read.items[0];
    const at = read.at ?? (first?.startedAt ? DateTime.formatIso(first.startedAt) : undefined);
    if (at !== undefined) sendBefore(at);
    const received = first && byItem.get(first.id);
    if (received?.direction === "in") {
      out.push({ message: received, runId: received.runId });
      continue;
    }
    // A tool row that only sent messages would show them twice.
    if (read.items.length > 0 && read.items.every((item) => byItem.has(item.id))) continue;
    out.push({ row, facts: read, runId: read.runId });
  }
  const tail = out.length;
  sendBefore("\uffff");
  // A live turn's status rows stay last.
  let status = tail;
  while (status > 0) {
    const entry = out[status - 1]!;
    if (!("row" in entry) || entry.facts.runId !== null || entry.facts.items.length > 0) break;
    status -= 1;
  }
  if (status < tail) out.push(...out.splice(status, tail - status));
  // An answer joins the message above it, with the work between them folded below both.
  for (let index = 1; index + 1 < out.length; index += 1) {
    const before = out[index - 1]!;
    const fold = out[index]!;
    const after = out[index + 1]!;
    if (!("row" in fold) || !fold.facts.isFold) continue;
    if (!("message" in before) || !("message" in after)) continue;
    if (before.message.peer.key !== after.message.peer.key) continue;
    out[index] = after;
    out[index + 1] = fold;
  }
  return out;
}

function draw<Row>(entries: ReadonlyArray<Entry<Row>>): ForkArrangedRow<Row>[] {
  const joins = (entry: Entry<Row> | undefined, key: string) =>
    entry !== undefined && "message" in entry && entry.message.peer.key === key;
  return entries.map((entry, index) => {
    if ("row" in entry) return { type: "row", row: entry.row };
    const { key } = entry.message.peer;
    return {
      type: "agent",
      message: entry.message,
      first: !joins(entries[index - 1], key),
      last: !joins(entries[index + 1], key),
    };
  });
}

/** Who each turn belongs to. A turn whose start is not loaded is in neither set. */
function turnOwners(items: ReadonlyArray<OrchestrationV2TurnItem>) {
  const users = new Set<RunId>();
  const others = new Set<RunId>();
  const startedByOthers = new Set<RunId>();
  for (const item of items) {
    if (item.runId === null) continue;
    if (item.type !== "user_message" && item.type !== "notification") continue;
    const attribution =
      item.type === "user_message"
        ? resolveUserMessagePresentation({ ...item, role: "user" }).attribution
        : "t3code";
    // A guest and the user's own schedule speak for the user; the user steering in keeps the turn.
    const byUser =
      (attribution === null && item.type === "user_message" && item.createdBy === "user") ||
      attribution === "guest" ||
      attribution === "automation";
    if (!byUser && !users.has(item.runId)) startedByOthers.add(item.runId);
    (byUser ? users : others).add(item.runId);
  }
  return { users, others, startedByOthers };
}

/**
 * The rows `filter` shows. Messages between agents become rows of their own in every filter, and
 * what the user has to answer stays in every filter.
 */
export function forkArrangeRows<Row>(input: {
  readonly rows: ReadonlyArray<Row>;
  readonly facts: (row: Row) => ForkRowFacts;
  /** Every loaded item of the thread, oldest first. */
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly messages: ReadonlyArray<ForkAgentMessage>;
  readonly filter: ForkAgentFilter;
  readonly openStretches: ReadonlySet<string>;
}): ForkArrangedRow<Row>[] {
  const { filter } = input;
  const entries = withAgentMessages(input.rows, input.facts, input.messages);
  if (filter.show === "everything") return draw(entries);
  const { users, others, startedByOthers } = turnOwners(input.items);
  const keptAnyway = (entry: Entry<Row>) =>
    "row" in entry && (entry.facts.runId === null || entry.facts.items.some(needsUser));
  if (filter.show === "agents") {
    return draw(
      entries.filter((entry) => {
        if ("message" in entry)
          return filter.only === null || entry.message.peer.key === filter.only;
        if (keptAnyway(entry)) return true;
        // The user stepped into a turn another agent started.
        return entry.runId !== null && users.has(entry.runId) && startedByOthers.has(entry.runId);
      }),
    );
  }

  const out: ForkArrangedRow<Row>[] = [];
  let hidden: Entry<Row>[] = [];
  const flush = () => {
    const messages = hidden.flatMap((entry) => ("message" in entry ? [entry.message] : []));
    // T3 Code's own notices are nobody talking, so a stretch of only those leaves no line.
    if (messages.length > 0) {
      // An earlier page can put messages in front, so an opened one answers to any of its own.
      const opened = messages.find((message) => input.openStretches.has(String(message.itemId)));
      const open = opened !== undefined;
      const id = String((opened ?? messages[0]!).itemId);
      const line = {
        type: "stretch" as const,
        id,
        peers: forkAgentPeers(messages).map(({ peer }) => peer),
        count: messages.length,
      };
      out.push({ ...line, state: open ? "open" : "closed" });
      if (open) out.push(...draw(hidden), { ...line, state: "end" });
    }
    hidden = [];
  };
  for (const entry of entries) {
    const shown =
      "row" in entry &&
      (keptAnyway(entry) ||
        entry.runId === null ||
        users.has(entry.runId) ||
        !others.has(entry.runId));
    if (!shown) {
      hidden.push(entry);
      continue;
    }
    flush();
    out.push({ type: "row", row: entry.row });
  }
  flush();
  return out;
}

/** Everything agents said in these items, oldest first. */
export const forkAgentMessagesIn = (
  items: ReadonlyArray<OrchestrationV2TurnItem>,
  environmentId: EnvironmentId,
): ForkAgentMessage[] => items.flatMap((item) => forkAgentMessageOf(item, environmentId) ?? []);

/** One line of a message, without its markdown. */
export function forkAgentPreview(text: string, peerTitle?: string | null): string {
  const line =
    text
      .split("\n")
      .find((candidate) => candidate.trim() !== "")
      ?.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*`]|^#+\s+/g, "")
      .trim() ?? "";
  if (!peerTitle) return line;
  // Agents open with "From the Infra (4:35 PM PT): ", which the row already says.
  const opening = /^From (?:the )?(.+?)(?: \([^)]*\))?[:.] +(?=\S)/.exec(line);
  return opening?.[1] === peerTitle ? line.slice(opening[0].length) : line;
}
