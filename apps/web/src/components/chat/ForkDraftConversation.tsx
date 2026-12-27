import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftMessage } from "@t3tools/contracts/forkCommaDrafts";
import { T, part, plural, useGT, useLocale, useMessages } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { Fragment, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useClientSettings } from "../../hooks/useSettings";
import { useTheme } from "../../hooks/useTheme";
import { cn } from "../../lib/utils";
import { formatDayAwareTimestamp, formatShortTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { PierreEntryIcon } from "./PierreEntryIcon";
import { useCommaConversation } from "./useCommaConversation";
import type { CommaDraftItem } from "./useCommaDraft";

/** The files a message carries, by name. */
export function DraftFiles({ names }: { readonly names: readonly string[] }) {
  const { resolvedTheme } = useTheme();
  if (names.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {Array.from(new Set(names)).map((name) => (
        <span
          key={name}
          className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-lg px-2 py-0.5 text-sm text-foreground/80 ring-1 ring-foreground/8 dark:ring-white/12"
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
    </div>
  );
}

const FACE_TONES = [
  "bg-violet-100 text-violet-700 dark:bg-violet-400/20 dark:text-violet-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200",
  "bg-teal-100 text-teal-800 dark:bg-teal-400/20 dark:text-teal-200",
  "bg-rose-100 text-rose-700 dark:bg-rose-400/20 dark:text-rose-200",
];

/** One person, who has initials. A channel, a group and a phone number have none. */
export const isPerson = (name: string) => /^\p{L}/u.test(name) && !name.includes(",");

export function Face({ name }: { readonly name: string }) {
  const words = name.trim().split(/\s+/);
  const [first = ""] = words;
  const last = words.length > 1 ? (words.at(-1) ?? "") : "";
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-full text-3xs font-medium uppercase",
        FACE_TONES[first.length % FACE_TONES.length],
      )}
    >
      {Array.from(first)[0]}
      {Array.from(last)[0]}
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

/** Names, "To" and "Subject" start in one column, so a conversation and its reply line up. */
export const DRAFT_COLUMNS = "grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 px-4";

/**
 * Messages as their app shows them: iMessage goes back and forth, mail and Slack read down a list.
 * `after` is the message above the first one, when something else draws it.
 */
export function ConversationMessages(props: {
  readonly bubbles: boolean;
  readonly messages: readonly ForkCommaDraftMessage[];
  readonly after?: ForkCommaDraftMessage | undefined;
  readonly subject?: string | undefined;
  /** Leaves out "Today" where nothing older is above it. */
  readonly todayIsPlain?: boolean | undefined;
}) {
  const { bubbles, messages } = props;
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
      : !(props.todayIsPlain && day === gt`Today`);
    if (bubbles) {
      return (
        <li key={message.id} className="flex flex-col px-3">
          {newDay || (last && message.sentAt - last.sentAt > HOUR_MS) ? (
            <time
              dateTime={date}
              className="py-2 text-center text-xs text-muted-foreground tabular-nums"
            >
              {`${day} ${time}`}
            </time>
          ) : null}
          <div
            className={cn(
              "mb-1.5 flex max-w-[78%] min-w-0 flex-col gap-1",
              message.isFromMe ? "items-end self-end" : "items-start self-start",
            )}
          >
            <span
              className={
                group && !message.isFromMe
                  ? "px-1 text-xs wrap-anywhere text-muted-foreground"
                  : "sr-only"
              }
            >
              {message.isFromMe ? gt`You` : message.sender}
            </span>
            {message.text !== "" ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <p
                      dir="auto"
                      className={cn(
                        "max-w-full rounded-2xl px-3.5 py-2 text-sm leading-5 whitespace-pre-wrap wrap-anywhere",
                        message.isFromMe
                          ? "rounded-br-md bg-primary/12 dark:bg-primary/30"
                          : "rounded-bl-md bg-card ring-1 ring-foreground/6 dark:bg-white/8",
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
          </div>
        </li>
      );
    }
    return (
      <Fragment key={message.id}>
        {newDay ? (
          <li className={cn(DRAFT_COLUMNS, "pt-2 text-xs text-muted-foreground")}>
            <span className="col-start-2">{day}</span>
          </li>
        ) : null}
        <li className={cn(DRAFT_COLUMNS, "py-1.5 text-sm leading-6")}>
          {message.isFromMe ? (
            <span className="truncate text-muted-foreground">{gt`You`}</span>
          ) : (
            <Tooltip>
              <TooltipTrigger render={<span className="truncate font-medium" />}>
                {firstName(message.sender)}
              </TooltipTrigger>
              <TooltipPopup>{message.sender}</TooltipPopup>
            </Tooltip>
          )}
          <div className="flex min-w-0 gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              {props.subject ? (
                <p dir="auto" className="font-medium wrap-anywhere">
                  {props.subject}
                </p>
              ) : null}
              {message.text !== "" ? (
                <p
                  dir="auto"
                  className={cn(
                    "whitespace-pre-wrap wrap-anywhere",
                    props.subject !== undefined && "leading-5.5",
                  )}
                >
                  {message.text}
                </p>
              ) : null}
              <DraftFiles names={message.attachments} />
            </div>
            <time
              dateTime={date}
              className="shrink-0 text-xs leading-6 text-muted-foreground tabular-nums"
            >
              {time}
            </time>
          </div>
        </li>
      </Fragment>
    );
  });
}

/** The message being answered lies behind the reply, as the sheet under it, and opens upward. */
export function ForkDraftConversation({
  environmentId,
  item,
}: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = Date.parse(`${useNowMinute()}Z`);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [open, setOpen] = useState(item.platform !== "gmail");
  const { allowed, history, busy, failed, watch, list, onScroll, reload, loadEarlier, showNewest } =
    useCommaConversation(environmentId, item, open);
  if (!allowed) return null;

  const messages = history?.messages ?? [];
  const latest = messages.findLast(({ isFromMe }) => !isFromMe) ?? messages.at(-1);
  const empty = history !== undefined && !latest && !history.nextCursor;
  const Chevron = open ? ChevronUpIcon : ChevronDownIcon;
  // Still there when empty, since it is what says the card is on screen.
  if (empty) return <div ref={watch} />;
  return (
    <div
      ref={watch}
      className="mx-2.5 -mb-3 rounded-t-2xl bg-foreground/[0.025] pb-3 ring-1 ring-foreground/6 dark:bg-white/4 dark:ring-white/8"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={gt`Conversation`}
        onClick={() => {
          showNewest();
          setOpen(!open);
        }}
        className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-t-2xl px-3 text-left text-sm outline-none hover:bg-foreground/2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {open || !latest ? (
          <span className="flex-1 text-muted-foreground tabular-nums">
            {!history ? (
              <T>Conversation</T>
            ) : history.nextCursor ? (
              gt`${{ count: messages.length }}+ messages`
            ) : (
              gt`${plural(messages.length, {
                one: part`${{ count: messages.length }} message`,
                other: part`${{ count: messages.length }} messages`,
              })}`
            )}
          </span>
        ) : (
          <>
            {latest.isFromMe || !isPerson(latest.sender) ? null : <Face name={latest.sender} />}
            <bdi className="max-w-[40%] shrink-0 truncate font-medium">
              {latest.isFromMe ? gt`You` : firstName(latest.sender)}
            </bdi>
            <span dir="auto" className="min-w-0 flex-1 truncate text-muted-foreground">
              {latest.text || latest.attachments.join(", ")}
            </span>
            <time
              dateTime={new Date(latest.sentAt).toISOString()}
              className="shrink-0 text-xs text-muted-foreground tabular-nums @max-md/draft:hidden"
            >
              {formatDayAwareTimestamp(
                new Date(latest.sentAt).toISOString(),
                timestampFormat,
                now,
                undefined,
                m,
              )}
            </time>
          </>
        )}
        <Chevron aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      {open && failed ? (
        <div
          role="status"
          className="flex items-center gap-1 px-3 pb-2 text-xs text-muted-foreground"
        >
          <T>Could not refresh conversation.</T>
          <Button size="xs" variant="ghost-muted" disabled={busy} onClick={reload}>
            <T>Try again</T>
          </Button>
        </div>
      ) : null}
      {open && history ? (
        <ScrollArea
          radius="none"
          scrollFade
          observeContent
          role="group"
          aria-label={gt`Messages`}
          aria-busy={busy}
          className="h-auto max-h-60"
          onScrollCapture={onScroll}
        >
          {history.nextCursor ? (
            <div className="flex justify-center">
              <Button size="xs" variant="ghost-muted" disabled={busy} onClick={loadEarlier}>
                <T>Earlier messages</T>
              </Button>
            </div>
          ) : null}
          <ol ref={list} className="pb-2.5">
            <ConversationMessages bubbles={item.platform === "imessage"} messages={messages} />
          </ol>
        </ScrollArea>
      ) : null}
    </div>
  );
}
