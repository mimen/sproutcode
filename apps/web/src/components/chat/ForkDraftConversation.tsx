import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkBotDraft } from "@t3tools/contracts/forkBotQuestions";
import type {
  ForkCommaDraftHistoryResult,
  ForkCommaDraftMessage,
  ForkCommaDraftVersion,
} from "@t3tools/contracts/forkCommaDrafts";
import { T, useGT, useLocale, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronsDownUpIcon, ChevronsUpDownIcon } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useTheme } from "../../hooks/useTheme";
import { observeIntersection } from "../../lib/observeIntersection";
import { observeResize } from "../../lib/observeResize";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatDayAwareTimestamp, formatShortTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  commaConversationKey,
  keepCommaConversation,
  useCommaConversations,
} from "./commaDraftEdits";
import { PierreEntryIcon } from "./PierreEntryIcon";

export type ForkConversationDraft = Pick<
  ForkBotDraft,
  "threadId" | "turnItemId" | "platform" | "version" | "moved"
> & {
  readonly environmentId: EnvironmentId;
  readonly conversationId: string;
};

/** The files a message carries, by name. */
export function DraftFiles({ names }: { readonly names: readonly string[] }) {
  const { resolvedTheme } = useTheme();
  if (names.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {Array.from(new Set(names)).map((name) => (
        <span
          key={name}
          className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-xs text-foreground"
        >
          <PierreEntryIcon
            pathValue={name}
            kind="file"
            theme={resolvedTheme}
            className="size-3.5"
          />
          <span dir="auto" className="min-w-0 wrap-anywhere">
            {name}
          </span>
        </span>
      ))}
    </span>
  );
}

/** A person's first name. An address, a number or a group stays whole. */
export const firstName = (name: string) =>
  /[,@\d]/.test(name) ? name : (name.trim().split(/\s+/)[0] ?? name);

const HOUR_MS = 60 * 60_000;
const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0);

function useDayLabel() {
  const gt = useGT();
  const locale = useLocale();
  const now = Date.parse(`${useNowMinute()}Z`);
  return (at: number) => {
    // Rounded, since a day around a clock change is not 24 hours.
    const days = Math.round((startOfDay(now) - startOfDay(at)) / (24 * HOUR_MS));
    if (days <= 0) return gt`Today`;
    if (days === 1) return gt`Yesterday`;
    return new Date(at).toLocaleDateString(locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
    });
  };
}

/**
 * Messages as their app shows them: email reads down one column, a chat goes back and forth.
 * `after` is the message above the first one, when something else draws it.
 */
export function ConversationMessages(props: {
  readonly chat: boolean;
  readonly messages: readonly ForkCommaDraftMessage[];
  readonly after?: ForkCommaDraftMessage | undefined;
  readonly subject?: string | undefined;
}) {
  const { chat, messages } = props;
  const gt = useGT();
  const dayLabel = useDayLabel();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const group =
    new Set(messages.flatMap(({ isFromMe, sender }) => (isFromMe ? [] : [sender]))).size > 1;
  return messages.map((message, index) => {
    const last = messages[index - 1] ?? props.after;
    const date = new Date(message.sentAt).toISOString();
    const time = formatShortTimestamp(date, timestampFormat);
    const day = dayLabel(message.sentAt);
    const newDay = last
      ? startOfDay(last.sentAt) !== startOfDay(message.sentAt)
      : chat || day !== gt`Today`;
    if (chat) {
      return (
        <Fragment key={message.id}>
          {newDay || (last && message.sentAt - last.sentAt > HOUR_MS) ? (
            <li className="pt-1 pb-0.5 text-center text-xs text-muted-foreground tabular-nums">
              <time dateTime={date}>{`${day} ${time}`}</time>
            </li>
          ) : null}
          <li
            className={cn(
              "flex max-w-[82%] min-w-0 flex-col gap-1",
              message.isFromMe ? "items-end self-end" : "items-start self-start",
            )}
          >
            {message.isFromMe ? (
              <span className="sr-only">{gt`You`}</span>
            ) : (
              <span
                className={group ? "px-1 text-xs wrap-anywhere text-muted-foreground" : "sr-only"}
              >
                {message.sender}
              </span>
            )}
            {message.text !== "" ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <div
                      dir="auto"
                      className={cn(
                        "max-w-full rounded-2xl px-3.5 py-2 text-sm leading-5 whitespace-pre-wrap wrap-anywhere",
                        message.isFromMe
                          ? "rounded-br-md bg-primary text-primary-foreground"
                          : "rounded-bl-md bg-foreground/8 text-foreground",
                      )}
                    />
                  }
                >
                  {message.text}
                </TooltipTrigger>
                <TooltipPopup>{time}</TooltipPopup>
              </Tooltip>
            ) : null}
            <DraftFiles names={message.attachments} />
          </li>
        </Fragment>
      );
    }
    return (
      <Fragment key={message.id}>
        {newDay ? (
          <li className="flex items-center gap-3 py-1 text-xs text-muted-foreground">
            {day}
            <span aria-hidden className="h-px flex-1 bg-border/70" />
          </li>
        ) : null}
        <li className="grid gap-x-4 py-1.5 text-sm leading-5.5 @lg/draft:grid-cols-[7rem_minmax(0,1fr)]">
          <div className="flex min-w-0 items-baseline justify-between gap-2 self-start">
            {message.isFromMe ? (
              <span className="font-medium text-muted-foreground">{gt`You`}</span>
            ) : (
              <Tooltip>
                <TooltipTrigger render={<span className="truncate font-medium" />}>
                  {firstName(message.sender)}
                </TooltipTrigger>
                <TooltipPopup>{message.sender}</TooltipPopup>
              </Tooltip>
            )}
            <time dateTime={date} className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {time}
            </time>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            {props.subject ? (
              <p dir="auto" className="font-medium wrap-anywhere">
                {props.subject}
              </p>
            ) : null}
            {message.text !== "" ? (
              <p dir="auto" className="whitespace-pre-wrap wrap-anywhere">
                {message.text}
              </p>
            ) : null}
            <DraftFiles names={message.attachments} />
          </div>
        </li>
      </Fragment>
    );
  });
}

export function ForkDraftConversation({ draft }: { readonly draft: ForkConversationDraft }) {
  const allowed = useAtomValue(
    serverEnvironment.getCommaDraftHistory.permissionAtom(draft.environmentId),
  );
  if (!allowed || !draft.version) return null;
  return <Conversation draft={draft} expected={draft.version} />;
}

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

function Conversation({
  draft,
  expected,
}: {
  readonly draft: ForkConversationDraft;
  readonly expected: ForkCommaDraftVersion;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = Date.parse(`${useNowMinute()}Z`);
  const timestamp = useClientSettings((settings) => settings.timestampFormat);
  const view = useOwnerWindow();
  const chat = draft.platform !== "gmail";
  const conversation = commaConversationKey(draft.environmentId, draft.conversationId);
  const history = useCommaConversations((state) => state.conversations.get(conversation));
  const [open, setOpen] = useState(chat);
  const [large, setLarge] = useState(false);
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
        environmentId: draft.environmentId,
        input: {
          threadId: draft.threadId,
          turnItemId: draft.turnItemId,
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

  const { draftId, draftUpdatedAt } = expected;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only visible conversations subscribe to the Comma feed.
  useEffect(() => {
    if (!visible) return;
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
  }, [load, open, visible, view, draftId, draftUpdatedAt]);

  const movedAt = draft.moved?.at;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the card just said somebody wrote, so their message has to be here
  useEffect(() => {
    if (movedAt !== undefined && visible) void load({ draftId, draftUpdatedAt });
  }, [load, movedAt, visible, draftId, draftUpdatedAt]);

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

  const latest = history?.messages.at(-1);
  const resize = large ? gt`Shrink conversation` : gt`Expand conversation`;
  return (
    <div
      className="group/conversation relative min-w-0 border-t border-border/70"
      ref={(node) =>
        node ? observeIntersection(node, (entry) => setVisible(entry.isIntersecting)) : undefined
      }
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          anchor.current = null;
          pinned.current = true;
          setOpen(!open);
        }}
        className="flex h-9 w-full cursor-pointer items-center gap-2 px-4 text-left text-xs outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ChevronDownIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 text-muted-foreground", !open && "-rotate-90")}
        />
        <span className="shrink-0 font-medium">
          <T>Conversation</T>
        </span>
        {history && latest ? (
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {history.nextCursor ? `${history.messages.length}+` : history.messages.length}
          </span>
        ) : null}
        {!open && latest ? (
          <>
            <span dir="auto" className="ms-2 min-w-0 flex-1 truncate text-muted-foreground">
              <bdi className="me-1.5 text-foreground">
                {latest.isFromMe ? gt`You` : firstName(latest.sender)}
              </bdi>
              {latest.text || latest.attachments.join(", ")}
            </span>
            <time
              dateTime={new Date(latest.sentAt).toISOString()}
              className="shrink-0 text-muted-foreground tabular-nums"
            >
              {formatDayAwareTimestamp(
                new Date(latest.sentAt).toISOString(),
                timestamp,
                now,
                undefined,
                m,
              )}
            </time>
          </>
        ) : null}
      </button>
      {open ? (
        <span
          className={cn(
            "absolute end-3 top-1.5",
            !large && "hidden group-has-data-has-overflow-y/conversation:block",
          )}
        >
          <Button
            size="icon-xs"
            variant="ghost-muted"
            title={resize}
            aria-label={resize}
            onClick={() => setLarge(!large)}
          >
            {large ? <ChevronsDownUpIcon aria-hidden /> : <ChevronsUpDownIcon aria-hidden />}
          </Button>
        </span>
      ) : null}
      {open && failed ? (
        <div
          role="status"
          className="flex items-center gap-1 px-4 pb-2 text-xs text-muted-foreground"
        >
          <T>Could not refresh conversation.</T>
          <Button
            size="xs"
            variant="ghost-muted"
            disabled={busy}
            onClick={() => void load(expected)}
          >
            <T>Try again</T>
          </Button>
        </div>
      ) : null}
      {open && history && !latest && !history.nextCursor ? (
        <p className="px-4 pb-3 text-xs text-muted-foreground">
          <T>No messages yet</T>
        </p>
      ) : null}
      {open && history && (latest || history.nextCursor) ? (
        <ScrollArea
          radius="none"
          scrollFade
          observeContent
          role="group"
          aria-label={gt`Conversation`}
          aria-busy={busy}
          className={cn("h-auto", large ? "max-h-[60dvh]" : chat ? "max-h-72" : "max-h-44")}
          onScrollCapture={(event) => {
            const el = viewportOf(list.current);
            if (!el || event.target !== el) return;
            pinned.current = atEnd(el);
            if (el.scrollTop < 20 && !atEnd(el) && history.nextCursor && !failed)
              void load(expected, history.nextCursor);
          }}
        >
          {history.nextCursor ? (
            <div className="flex justify-center">
              <Button
                size="xs"
                variant="ghost-muted"
                disabled={busy}
                onClick={() => void load(expected, history.nextCursor)}
              >
                <T>Earlier messages</T>
              </Button>
            </div>
          ) : null}
          <ol ref={list} className={cn("flex flex-col px-4 pb-3", chat && "gap-1.5")}>
            <ConversationMessages chat={chat} messages={history.messages} />
          </ol>
        </ScrollArea>
      ) : null}
    </div>
  );
}
