import { useAtomValue } from "@effect/atom-react";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { forkInboxUndoesIn } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxUpdateTalkId,
  forkUpdateOutcome,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import { forkInboxTogetherLabel } from "@t3tools/client-runtime/state/fork-inbox-text";
import { useIsFocused } from "@react-navigation/native";
import * as Atom from "effect/reactivity/Atom";
import { useGT, useMessages } from "gt-react-native";
import { createContext, type ReactNode, use, useEffect, useLayoutEffect, useState } from "react";
import { View } from "react-native";

import { Toast } from "../../components/ui/Toast";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  inboxAtoms,
  inboxNoticeAtom,
  inboxRatedAtom,
  inboxReadingAtom,
  inboxSession,
  undoInboxAnswer,
} from "../../state/fork-inbox-list";
import { useInboxNavigation } from "./useInboxNavigation";

const NOTICE_MS = 8_000;
/** The conversations in front of the user, each of which shows the line itself. */
const inThreadAtom = Atom.make(0).pipe(Atom.keepAlive);

/** Shows the line above a conversation's composer, and in the list beside it no more. */
export function InboxThreadToast(props: {
  /** The entry open on the composer, by its id. It says itself what became of it. */
  readonly open: string | null;
}) {
  const isFocused = useIsFocused();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the list beside a conversation is another screen, which only learns from here that this one is in front
  useEffect(() => {
    if (!isFocused) return;
    appAtomRegistry.update(inThreadAtom, (count) => count + 1);
    return () => appAtomRegistry.update(inThreadAtom, (count) => count - 1);
  }, [isFocused]);
  return <InboxToast open={props.open} />;
}

/** The list's own line, for as long as no conversation or item beside it shows one. */
export function InboxListToast({ bottom }: { readonly bottom: number }) {
  const inThread = useAtomValue(inThreadAtom) > 0;
  const onPage = useAtomValue(inboxReadingAtom) !== null;
  return inThread || onPage ? null : <InboxToast inList bottom={bottom} />;
}
const clear = () => appAtomRegistry.set(inboxNoticeAtom, null);

interface LinePlace {
  readonly bottom: number;
  readonly reading: ForkInboxBriefingEntry | undefined;
}
const InboxLineContext = createContext<{
  readonly place: (place: LinePlace | null) => void;
  /** How tall the line is, or 0 while there is none. */
  readonly height: number;
} | null>(null);

/**
 * Holds the line for a screen that turns from one item to the next. A page is drawn anew when its
 * item has loaded, and a press that began on a line of its own would end on nothing. So the pages
 * only say where the line goes, and it stays the same one.
 */
export function InboxLineHost({ children }: { readonly children: ReactNode }) {
  const [at, setAt] = useState<LinePlace | null>(null);
  const [height, setHeight] = useState(0);
  return (
    <InboxLineContext value={{ place: setAt, height }}>
      {children}
      {at ? <InboxLine bottom={at.bottom} reading={at.reading} onHeight={setHeight} /> : null}
    </InboxLineContext>
  );
}

/** The last answer with its Undo, or else what the Inbox last had to say. */
export function InboxToast(props: InboxLineProps) {
  const host = use(InboxLineContext);
  return host && props.bottom !== undefined ? (
    <PlacedLine {...props} host={host} bottom={props.bottom} />
  ) : (
    <InboxLine {...props} />
  );
}

function PlacedLine(
  props: InboxLineProps & {
    readonly host: NonNullable<React.ContextType<typeof InboxLineContext>>;
    readonly bottom: number;
  },
) {
  const { bottom, reading, foot = bottom } = props;
  const { place, height } = props.host;
  // The next page takes its place in the same commit, so the line never leaves in between.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the line is drawn above this page, which only learns from here where it goes
  useLayoutEffect(() => {
    place({ bottom, reading });
    return () => place(null);
  }, [place, bottom, reading]);
  const lift = foot === bottom && height > 0 ? height + 8 : 0;
  return props.above ? (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 26, right: 26, bottom: foot + lift }}
    >
      {props.above}
    </View>
  ) : null;
}

interface InboxLineProps {
  /** Left out where it takes its place among other things, as above a thread's composer. */
  readonly bottom?: number;
  /** In the list, where an update that comes back is in sight. On a page it opens again. */
  readonly inList?: boolean;
  /** The report that is open. A question answered in it comes back in it. */
  readonly reading?: ForkInboxBriefingEntry | undefined;
  /** What is in front of the user by its id, which leaves nothing to say about it. */
  readonly open?: string | null;
  /** Sits right above the reply box, and over the line where that is there too. */
  readonly above?: ReactNode;
  /** Where that is, if the line is somewhere else. */
  readonly foot?: number;
}

function InboxLine(
  props: InboxLineProps & { readonly onHeight?: ((height: number) => void) | undefined },
) {
  const gt = useGT();
  const { openEntry, openReport, openThread } = useInboxNavigation();
  const pending = useAtomValue(inboxSession.stateAtom, (state) => state.pending.at(-1));
  const notice = useAtomValue(inboxNoticeAtom);
  const rated = useAtomValue(inboxRatedAtom);
  const isSaid = notice?.type === "success" && !!notice.about && notice.about === props.open;
  const shown = pending || isSaid ? null : notice;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a notice leaves after a while on screen, not after a while of existing
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(clear, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  const { reading } = props;
  const foot = props.foot ?? props.bottom;
  const apart = foot !== props.bottom;
  const m = useMessages();
  const update = useAtomValue(
    inboxAtoms.inboxAtom,
    ({ updates }) =>
      pending && updates.find((other) => pending.closes.includes(forkInboxUpdateId(other))),
  );
  const { onHeight } = props;
  const isThere = pending !== undefined || shown !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- what sits over the line comes down once the line has left
  useEffect(() => {
    if (!isThere) onHeight?.(0);
  }, [isThere, onHeight]);
  if (!isThere && !props.above) return null;
  const done =
    pending &&
    {
      answer: update ? gt`Got it` : gt`Answered`,
      dismiss: gt`Dismissed`,
      send: gt`Sending`,
      reply: gt`Reply sent`,
      thread: gt`Thread started`,
      more: gt`More like this`,
      less: gt`Less like this`,
      lower: gt`Lower priority`,
      snooze: gt`Snoozed`,
      done: gt({ context: "a task the user finished" })`Done`,
    }[pending.kind];
  const { kind } = pending ?? {};
  const isRated = kind !== "lower" && rated !== null && pending?.closes.includes(rated.closes);
  // Another item is on screen by then, so it says what changed from now on.
  const outcome =
    update?.kinds?.length && (kind === "lower" || kind === "less" || kind === "more")
      ? forkUpdateOutcome(kind, update, {
          m,
          ...(isRated ? { reason: rated.reason, bot: rated.bot } : {}),
        })
      : null;
  // The next item is already on screen, so it says which one Undo brings back.
  const { type, name: event = "", part } = pending?.did ?? {};
  const named =
    type === "done"
      ? gt`Done: ${{ task: event }}`
      : type === undefined
        ? null
        : part === "all"
          ? gt`Accepted all of “${{ event }}”`
          : part
            ? gt`Accepted ${{ date: part }} of “${{ event }}”`
            : gt`Accepted “${{ event }}”`;
  const thread = shown?.thread;
  const line = (
    <View
      pointerEvents="box-none"
      onLayout={onHeight && (({ nativeEvent }) => onHeight(nativeEvent.layout.height))}
      style={
        props.bottom === undefined
          ? { paddingHorizontal: 26, paddingBottom: 8, gap: 8 }
          : { position: "absolute", left: 26, right: 26, bottom: props.bottom, gap: 8 }
      }
    >
      {apart ? null : props.above}
      {pending ? (
        <Toast
          message={
            pending.held
              ? gt`Waiting to send`
              : (forkInboxTogetherLabel(pending, m) ?? named ?? outcome ?? done!)
          }
          {...(pending.together && pending.label ? { description: pending.label } : {})}
          singleLine={outcome === null}
          action={{
            label: gt`Undo`,
            onPress: () => {
              const here =
                reading && forkInboxUndoesIn(reading, appAtomRegistry.get(inboxSession.stateAtom));
              const returned = undoInboxAnswer();
              if (update && !props.inList && !pending.together)
                openEntry(forkInboxUpdateTalkId(update));
              if (!returned || here) return;
              if (pending.kind === "done") openReport(returned);
              else openEntry(returned);
            },
          }}
        />
      ) : shown ? (
        <Toast
          message={shown.title}
          {...(shown.description ? { description: shown.description } : {})}
          tone={shown.type === "error" ? "danger" : "success"}
          {...(thread
            ? {
                action: {
                  label: gt({ context: "verb, open a link" })`Open`,
                  onPress: () => {
                    clear();
                    openThread(thread);
                  },
                },
              }
            : {})}
          dismissMode="swipe"
          onDismiss={clear}
        />
      ) : null}
    </View>
  );
  if (!apart || !props.above) return line;
  return (
    <>
      {line}
      <View
        pointerEvents="box-none"
        style={{ position: "absolute", left: 26, right: 26, bottom: foot }}
      >
        {props.above}
      </View>
    </>
  );
}
