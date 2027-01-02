import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxElapsed,
  type ForkInboxExchange,
  forkInboxExchange,
  forkInboxNewsLabel,
  type ForkInboxTalked,
} from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  type ForkInboxHistoryEntry,
  forkInboxTalkId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxOutgoing } from "@t3tools/client-runtime/state/fork-inbox-session";
import type { ForkInboxTalkRun } from "@t3tools/contracts/forkInboxTalk";
import { useGT, useMessages } from "gt-react";
import { PaperclipIcon } from "lucide-react";

import { useNowSecond } from "../../hooks/useNowSecond";
import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { useEnvironment } from "../../state/environments";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { inboxSession } from "./inboxSession";
import { InboxSourceIcon } from "./InboxSource";

type Entry = Pick<
  ForkInboxEntry | ForkInboxHistoryEntry,
  "environmentId" | "threadId" | "botId" | "key"
>;
type Bots = ReturnType<typeof useInboxBots>;

/** The entry as its words know it: a card that replaced another has the first one's. */
const talkEntry = <T extends Parameters<typeof forkInboxTalkId>[0]>(
  entry: T,
  item: ForkInboxTalked | null,
) => ({
  ...entry,
  talk: item?.forkTalk ? { id: item.forkTalk.id } : undefined,
});

export function useInboxExchange(entry: Entry, item: ForkInboxTalked | null): ForkInboxExchange {
  const about = forkInboxTalkId(talkEntry(entry, item));
  const outgoing = useAtomValue(inboxSession.stateAtom, (state) => state.outgoing);
  return forkInboxExchange(
    item,
    outgoing.filter((message) => message.about === about),
  );
}

/**
 * Words stay in the reply box for as long as they can be undone. They are on their way by then, so
 * the box looks empty, and is locked while they leave.
 */
export function useInboxReplyBox(
  entry: Parameters<typeof forkInboxTalkId>[0],
  item: ForkInboxTalked | null,
  text: string,
) {
  const about = forkInboxTalkId(talkEntry(entry, item));
  const phase = useAtomValue(
    inboxSession.stateAtom,
    (state) =>
      state.outgoing.findLast(
        (message) =>
          message.about === about && message.phase !== "sent" && message.text === text.trim(),
      )?.phase,
  );
  return {
    value: phase === undefined ? text : "",
    locked: phase === "sending" || phase === "held",
    hidden: phase !== undefined,
  };
}

/** Its bot sent it back. The same mark in the list and beside the title. */
export function InboxNews({ news }: { news: string | undefined }) {
  const label = forkInboxNewsLabel(news, useMessages());
  if (!label) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-info-foreground">
      <span aria-hidden className="size-1.5 rounded-full bg-info" />
      {label}
    </span>
  );
}

/** Words that did not go out, with what can be done about it. */
function Unsent(props: {
  message: ForkInboxOutgoing;
  machine: string;
  onEdit: (text: string) => void;
}) {
  const { message } = props;
  const gt = useGT();
  const isHeld = message.phase === "held";
  // The same press would be refused again. The item has its button for a new one.
  const isRefusedPress = message.pick !== undefined && message.editable;
  return (
    <div className="flex max-w-[80%] flex-col items-end gap-1 self-end">
      <div
        dir="auto"
        className="rounded-2xl bg-message px-3 py-2 text-sm whitespace-pre-wrap text-message-foreground wrap-anywhere"
      >
        {message.text}
        {message.attachments?.map(({ id, name }) => (
          <span key={id} className="flex items-center gap-1 text-xs">
            <PaperclipIcon aria-hidden className="size-3 shrink-0" />
            {name}
          </span>
        ))}
      </div>
      <div role="status" className="flex items-center gap-1 text-xs text-muted-foreground">
        <span className={cn(!isHeld && "text-destructive-foreground")}>
          {isHeld
            ? gt`Sends when ${{ machine: props.machine }} is back`
            : (message.error ?? gt`This was not sent.`)}
        </span>
        {!isHeld && !isRefusedPress && (
          <Button size="xs" variant="ghost-muted" onClick={() => inboxSession.retry(message.id)}>
            {gt`Try again`}
          </Button>
        )}
        {message.editable && (
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => {
              const text = inboxSession.recall(message.id);
              if (text !== null && message.pick === undefined) props.onEdit(text);
            }}
          >
            {message.pick === undefined ? gt`Edit` : gt`Dismiss`}
          </Button>
        )}
      </div>
    </div>
  );
}

/** What T3 knows of the bot's work: that it has the item, since when, and the step if it named one. */
function Working(props: {
  since: string;
  arrived: boolean;
  run: ForkInboxTalkRun | undefined;
  entry: Entry;
  bots: Bots;
}) {
  const gt = useGT();
  const elapsed = forkInboxElapsed(props.since, useNowSecond());
  const key = forkInboxBotKey(props.entry);
  return (
    <div className="flex items-start gap-2.5 text-sm">
      <span className="flex h-5 shrink-0 items-center">
        <InboxSourceIcon source={key} bots={props.bots} className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 leading-5">
          <span dir="auto" className="truncate font-medium">
            {props.bots.name(key)}
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <Spinner size="xs" />
            {!props.arrived
              ? gt`Sending`
              : props.run?.started === false
                ? gt`Finishing other work first`
                : gt`Working for ${{ time: elapsed }}`}
          </span>
        </div>
        {props.run?.step && (
          <p dir="auto" className="truncate text-muted-foreground">
            {props.run.step}
          </p>
        )}
      </div>
    </div>
  );
}

/** On top of the reply box: that its bot has the item, or that the user's words did not go out. */
export function InboxTalk(props: {
  entry: Entry;
  exchange: ForkInboxExchange;
  run: ForkInboxTalkRun | undefined;
  bots: Bots;
  onEdit: (text: string) => void;
  className?: string;
}) {
  const { entry, exchange } = props;
  const { unsent, workingSince, arrived } = exchange;
  const machine = useEnvironment(entry.environmentId)?.label ?? "";
  if (unsent.length === 0 && workingSince === null) return null;
  return (
    <div
      className={cn(
        "flex max-h-[45dvh] shrink flex-col gap-3 overflow-y-auto pb-1",
        props.className,
      )}
    >
      {unsent.map((message) => (
        <Unsent key={message.id} message={message} machine={machine} onEdit={props.onEdit} />
      ))}
      {workingSince && (
        <Working
          since={workingSince}
          arrived={arrived}
          run={props.run}
          entry={entry}
          bots={props.bots}
        />
      )}
    </div>
  );
}
