// fork: comma-drafts. The conversation a draft belongs to: reading it from Comma, and keeping it.
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  ForkCommaDraftHistoryResult,
  ForkCommaDraftMessage,
  ForkCommaDraftVersion,
} from "@t3tools/contracts/forkCommaDrafts";
import * as DateTime from "effect/DateTime";
import { type UIEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { observeIntersection } from "../../lib/observeIntersection";
import { observeResize } from "../../lib/observeResize";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  commaConversationKey,
  keepCommaConversation,
  useCommaConversations,
} from "./commaDraftEdits";
import type { CommaDraftItem } from "./useCommaDraft";

function mergePage(
  current: ForkCommaDraftHistoryResult | undefined,
  page: ForkCommaDraftHistoryResult,
  earlier: boolean,
) {
  if (!current) return page;
  const oldest = earlier ? page : current;
  const newest = earlier ? current : page;
  const overlap = oldest.messages.findIndex((message) => message.id === newest.messages[0]?.id);
  if (!earlier && (overlap <= 0 || !page.nextCursor)) return page;
  return {
    ...oldest,
    messages: [...oldest.messages.slice(0, overlap < 0 ? undefined : overlap), ...newest.messages],
  };
}

const viewportOf = (list: HTMLElement | null) =>
  list?.closest<HTMLElement>("[data-slot=scroll-area-viewport]") ?? null;
const atEnd = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop < 4;

/** The conversation beside an open draft. It reads while its card is on screen, and keeps reading while `open`. */
export function useCommaConversation(
  environmentId: EnvironmentId,
  item: CommaDraftItem,
  open: boolean,
) {
  const allowed = useAtomValue(
    serverEnvironment.getCommaDraftHistory.permissionAtom(environmentId),
  );
  const { draftId, draftUpdatedAt } = item;
  const view = useOwnerWindow();
  const conversation = commaConversationKey(environmentId, item.conversationId);
  const history = useCommaConversations((state) => state.conversations.get(conversation));
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const anchor = useRef<number | null>(null);
  const pinned = useRef(true);
  const list = useRef<HTMLOListElement>(null);
  const request = useRef<AbortController | null>(null);
  const read = useAtomCommand(serverEnvironment.getCommaDraftHistory, { reportFailure: false });
  const load = useStableCallback(async (version: ForkCommaDraftVersion, cursor?: string) => {
    if (request.current || view.document.hidden) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    const result = await read(
      {
        environmentId: environmentId,
        input: {
          threadId: item.threadId,
          turnItemId: item.id,
          expected: version,
          ...(cursor ? { cursor } : {}),
        },
      },
      { signal: controller.signal },
    );
    if (controller.signal.aborted) return;
    request.current = null;
    setBusy(false);
    setFailed(result._tag !== "Success");
    if (result._tag !== "Success") return;
    const el = viewportOf(list.current);
    anchor.current = !el || atEnd(el) ? null : el.scrollTop - (cursor ? el.scrollHeight : 0);
    keepCommaConversation(conversation, (current) => mergePage(current, result.value, !!cursor));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only visible conversations subscribe to the Comma feed.
  useEffect(() => {
    if (!visible || !allowed) return;
    const refresh = () => void load({ draftId, draftUpdatedAt });
    // A folded email thread loads once too. The read also has the server check the draft with Comma.
    refresh();
    const stop = () => {
      request.current?.abort();
      request.current = null;
    };
    if (!open) return stop;
    const timer = view.setInterval(refresh, 30_000);
    view.document.addEventListener("visibilitychange", refresh);
    return () => {
      view.clearInterval(timer);
      view.document.removeEventListener("visibilitychange", refresh);
      stop();
    };
  }, [load, open, visible, view, allowed, draftId, draftUpdatedAt]);

  const movedAt = item.moved?.at;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the card just said somebody wrote, so their message has to be here
  useEffect(() => {
    if (movedAt !== undefined && visible && allowed) void load({ draftId, draftUpdatedAt });
  }, [load, movedAt, visible, allowed, draftId, draftUpdatedAt]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- retain the reading position when earlier messages are inserted.
  useLayoutEffect(() => {
    const rows = list.current;
    const el = viewportOf(rows);
    if (!el || !rows || !open || !history) return;
    const y = anchor.current;
    el.scrollTop = y === null ? el.scrollHeight : y < 0 ? el.scrollHeight + y : y;
    return observeResize([rows, el], () => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
  }, [history, open]);

  const loadEarlier = () => {
    if (history?.nextCursor) void load({ draftId, draftUpdatedAt }, history.nextCursor);
  };
  return {
    allowed,
    history,
    busy,
    failed,
    /** For the element whose place on screen decides whether to read. */
    watch: (node: Element | null) =>
      node ? observeIntersection(node, (entry) => setVisible(entry.isIntersecting)) : undefined,
    /** For the list of messages, inside a ScrollArea. */
    list,
    onScroll: (event: UIEvent) => {
      const el = viewportOf(list.current);
      if (!el || event.target !== el) return;
      pinned.current = atEnd(el);
      if (el.scrollTop < 20 && !atEnd(el) && !failed) loadEarlier();
    },
    reload: () => void load({ draftId, draftUpdatedAt }),
    loadEarlier,
    /** The next time the messages show, they show the newest. */
    showNewest: () => {
      anchor.current = null;
      pinned.current = true;
    },
  };
}

export const commaDraftSentAt = (item: CommaDraftItem) =>
  item.draftDelivery?.at ?? DateTime.toEpochMillis(item.completedAt ?? item.updatedAt);

/** A sent message, and what came before it as far as this app has seen it. */
export function useSentConversation(environmentId: EnvironmentId, item: CommaDraftItem) {
  const history = useCommaConversations((state) =>
    state.conversations.get(commaConversationKey(environmentId, item.conversationId)),
  );
  const sentAt = commaDraftSentAt(item);
  const sent: ForkCommaDraftMessage = {
    id: item.id,
    text: item.text,
    sender: "",
    isFromMe: true,
    sentAt,
    attachments: item.attachments,
  };
  // Another draft in this conversation may have read it again since, with this message in it.
  const before = (history?.messages ?? []).filter(
    (message) =>
      message.sentAt < sentAt && !(message.isFromMe && message.text.trim() === item.text.trim()),
  );
  return { before, sent };
}
