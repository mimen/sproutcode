import { useAtomValue } from "@effect/atom-react";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  type ForkInboxExchange,
  forkInboxExchange,
  forkInboxNoteLabel,
} from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  forkInboxBotKey,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxUpdateItem,
  forkInboxUpdateTalkId,
  forkUpdateOutcome,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { KeybindingCommand } from "@t3tools/contracts/keybindings";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpRightIcon,
  CheckIcon,
  type LucideIcon,
  NewspaperIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { inboxThreadRef, useForkInboxUpdate, type useInboxBots } from "../../state/forkInbox";
import { useEnvironmentScope } from "../../state/session";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Skeleton } from "../ui/skeleton";
import {
  InboxFrame,
  InboxProse,
  MessageReply,
  editInboxMessage,
  messageDraftKey,
} from "./InboxItem";
import { INBOX_SETTLE_MS } from "./inboxClicks";
import { inboxSession } from "./inboxSession";
import { inboxCommandOf, inboxShortcut, spendInboxKey } from "./inboxShortcuts";
import { InboxTalk } from "./InboxTalk";
import { type InboxUpdateDone, setInboxUpdateDone } from "./inboxUpdateDone";
import { InboxUpdateDetail } from "./InboxUpdateDetail";
import type { InboxActions } from "./useInboxActions";
import { useInboxSeen } from "./useInboxSeen";

type Bots = ReturnType<typeof useInboxBots>;
type Choice = InboxUpdateDone["choice"];

const COMMANDS: Partial<Record<KeybindingCommand, Choice>> = {
  "inbox.gotIt": "gotIt",
  "inbox.lowerPriority": "lower",
  "inbox.lessLikeThis": "less",
  "inbox.moreLikeThis": "more",
};

/** The four things to do with an update besides asking about it. None of them answers anything. */
function UpdateChoices(props: { disabled: boolean; onChoose: (choice: Choice) => void }) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const choices: readonly (readonly [Choice, LucideIcon, string, KeybindingCommand])[] = [
    ["gotIt", CheckIcon, gt`Got it`, "inbox.gotIt"],
    ["lower", ArrowDownIcon, gt`Lower priority`, "inbox.lowerPriority"],
    ["less", ThumbsDownIcon, gt`Less like this`, "inbox.lessLikeThis"],
    ["more", ThumbsUpIcon, gt`More like this`, "inbox.moreLikeThis"],
  ];
  return (
    <div className="@container/choices">
      <div className="grid grid-cols-2 gap-0.5 p-1.5 @xl/choices:flex @xl/choices:justify-between">
        {choices.map(([choice, Icon, label, command]) => {
          const key = inboxShortcut(keybindings, command);
          return (
            <Button
              key={choice}
              size="sm"
              variant="ghost"
              disabled={props.disabled}
              onClick={() => props.onChoose(choice)}
            >
              <span
                className={cn(
                  "flex w-full items-center gap-1.5 text-sm",
                  choice !== "gotIt" && "font-normal",
                )}
              >
                <Icon aria-hidden className="hidden size-4 shrink-0 @2xs/choices:block" />
                <span className="min-w-0 flex-1 truncate text-start">{label}</span>
                {key && (
                  <span className="hidden @xl/choices:flex pointer-coarse:hidden">
                    <Kbd>{key}</Kbd>
                  </span>
                )}
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

/** What the user asked and what came of it, over the update it is about. */
function Answered(props: { exchange: ForkInboxExchange; threadRef: ScopedThreadRef }) {
  const m = useMessages();
  const gt = useGT();
  return (
    <section aria-label={gt`Your question`} className="flex flex-col gap-2 border-b pb-6">
      {props.exchange.latest.map((said) =>
        said.from === "user" ? (
          <p
            key={said.id}
            dir="auto"
            className="text-sm leading-6 whitespace-pre-wrap text-muted-foreground wrap-anywhere"
          >
            {said.text}
          </p>
        ) : said.from === "t3" ? (
          <p key={said.id} className="text-sm leading-6">
            {forkInboxNoteLabel(said.note, m)}
          </p>
        ) : (
          <ChatMarkdown
            key={said.id}
            text={said.text}
            cwd={undefined}
            threadRef={props.threadRef}
            className="text-base leading-7"
            lineBreaks
          />
        ),
      )}
    </section>
  );
}

function UpdateLink({ url }: { url: string }) {
  const host = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url;
  const gt = useGT();
  return (
    <div className="flex">
      <Button
        size="sm"
        variant="outline"
        render={<a href={url} target="_blank" rel="noopener noreferrer" />}
      >
        <span className="max-w-80 truncate">{gt`Open ${{ host }}`}</span>
        <ArrowUpRightIcon />
      </Button>
    </div>
  );
}

/** News that asks nothing: read it, do one thing with it or ask about it, and the next one opens. */
export function InboxUpdate(props: {
  update: ForkInboxUpdateEntry;
  /** Read ahead, since one press away. */
  next: ForkInboxUpdateEntry | null;
  bots: Bots;
  actions: InboxActions;
  nowMs: number;
  onBack: (() => void) | undefined;
  /** It has left the list, and something else opens. */
  onClosed: () => void;
  /** It is back, and opens again. */
  onReturned: (update: ForkInboxUpdateEntry) => void;
}) {
  const { update, bots, actions, nowMs } = props;
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const canOperate = useEnvironmentScope(update.environmentId, AuthOrchestrationOperateScope);
  const query = useForkInboxUpdate(update, props.next);
  const id = forkInboxUpdateId(update);
  const about = forkInboxUpdateTalkId(update);
  const item = forkInboxUpdateItem(update);
  const outgoing = useAtomValue(inboxSession.stateAtom, (state) => state.outgoing);
  const error = useAtomValue(inboxSession.stateAtom, (state) => state.errors.get(id));
  const bot = bots.name(forkInboxBotKey(update));
  const threadRef = inboxThreadRef(update);

  // The headline and link are here at once. What was saved apart follows, and can be missing.
  const opened = query.data?.update;
  const content = opened?.id === update.id ? opened : null;
  const loading = content === null && query.data === null && query.isPending;
  const talked = opened?.talk ? { type: "update" as const, forkTalk: opened.talk } : null;
  const exchange = forkInboxExchange(
    talked,
    outgoing.filter((message) => message.about === about),
  );
  const isAnswered =
    exchange.workingSince === null &&
    exchange.latest.some(({ from }) => from !== "user") &&
    exchange.latest.every((said) => said.outgoing === undefined);
  const working = exchange.workingSince !== null;

  useInboxSeen(item, actions);

  const shownAt = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the clock when another update, or newer news of this one, reaches the screen
  useEffect(() => {
    shownAt.current = performance.now();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the id is what changes on screen
  }, [id]);
  const isSettled = () => performance.now() - shownAt.current >= INBOX_SETTLE_MS;
  const labels = {
    gotIt: gt`Got it`,
    lower: gt`Lower priority`,
    less: gt`Less like this`,
    more: gt`More like this`,
  };
  const choose = (choice: Choice) => {
    if (!canOperate || !isSettled()) return;
    const run = {
      gotIt: () => actions.acknowledge([update], update.text),
      lower: () => actions.lower(update),
      less: () => actions.rate(update, "less"),
      more: () => actions.rate(update, "more"),
    }[choice];
    run();
    setInboxUpdateDone({
      choice,
      // Another item is on screen by then. Without a kind to name, the headline says which it was.
      ...(choice !== "gotIt" && update.kinds?.length
        ? { text: forkUpdateOutcome(choice, update, { m }) }
        : { text: labels[choice], about: update.text }),
      closes: [id],
      undo: async () => {
        const undone =
          choice === "gotIt"
            ? await actions.restoreUpdates([update])
            : choice === "lower"
              ? await actions.unlower(update)
              : await actions.unrate(update);
        if (undone) props.onReturned(update);
        return undone;
      },
    });
    props.onClosed();
  };
  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    const command = inboxCommandOf(event, keybindings, { updateOpen: true });
    const choice = command && COMMANDS[command];
    if (!choice) return;
    // Pressed too early it does nothing, rather than scroll the page or press a line of the list.
    spendInboxKey(event);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (!working) choose(choice);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener for as long as the update is on screen
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);

  const url = update.url;
  return (
    <InboxFrame
      entry={{ ...item, botId: update.botId }}
      bots={bots}
      onBack={props.onBack}
      kind={
        <>
          <NewspaperIcon aria-hidden className="size-3.5" />
          {gt`Update`}
        </>
      }
      due={
        <time dateTime={update.at} className="tabular-nums">
          {formatDayAwareTimestamp(update.at, timestampFormat, nowMs)}
        </time>
      }
      talk={
        !isAnswered && (
          <InboxTalk
            entry={{ ...item, botId: update.botId }}
            item={talked}
            exchange={exchange}
            run={query.data?.talkRun}
            bots={bots}
            onEdit={(words) => editInboxMessage(messageDraftKey(item, null), words)}
          />
        )
      }
      reply={
        <MessageReply
          entry={item}
          actions={actions}
          bot={bot}
          placeholder={opened?.talk ? gt`Ask another question` : gt`Ask ${{ bot }} about this`}
          onStop={
            query.data?.talkRun ? () => void actions.stop(item, query.data!.talkRun!) : undefined
          }
          ask={(text, ready, onLeave) => {
            setInboxUpdateDone(null);
            actions.ask(update, text, ready, onLeave);
          }}
          onSent={props.onClosed}
          // Its bot has it, so there is nothing to do with it but wait or add to the question.
          choices={!working && <UpdateChoices disabled={!canOperate} onChoose={choose} />}
        />
      }
    >
      {isAnswered && <Answered exchange={exchange} threadRef={threadRef} />}
      {error && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {`${gt`Not sent`}. ${error}`}
        </p>
      )}
      {loading && update.detail !== undefined ? (
        <>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-48 w-full" />
        </>
      ) : (
        <InboxUpdateDetail
          key={content?.id}
          detail={content?.detail}
          environmentId={update.environmentId}
          threadRef={threadRef}
        >
          {content?.body && <InboxProse text={content.body} threadRef={threadRef} />}
        </InboxUpdateDetail>
      )}
      {url && <UpdateLink url={url} />}
      {content?.earlier && content.earlier.length > 0 && (
        <section aria-label={gt`Earlier`} className="mt-2 flex flex-col gap-4 border-t pt-5">
          <h3 className="text-xs font-medium text-muted-foreground">{gt`Earlier`}</h3>
          <ol>
            {content.earlier.map((entry) => (
              <li key={entry.id} className="group/entry relative ps-6 pb-6 last:pb-0">
                <span
                  aria-hidden
                  className="absolute start-[3.5px] top-3 -bottom-1 w-px bg-border group-last/entry:hidden"
                />
                <span
                  aria-hidden
                  className="absolute start-0 top-1 size-2 rounded-full border border-muted-foreground/60 bg-background"
                />
                <time
                  dateTime={entry.at}
                  className="block text-xs text-muted-foreground first-letter:uppercase"
                >
                  {formatDayAwareTimestamp(entry.at, timestampFormat, nowMs)}
                </time>
                <p dir="auto" className="mt-1 text-sm font-medium wrap-anywhere">
                  {entry.text}
                </p>
                {entry.body && (
                  <div className="mt-1 text-muted-foreground">
                    <InboxProse text={entry.body} threadRef={threadRef} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </InboxFrame>
  );
}
