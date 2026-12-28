import { useAtomValue } from "@effect/atom-react";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { forkInboxUndoesIn } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { useGT } from "gt-react";
import {
  AlertCircleIcon,
  ArrowDownIcon,
  CheckIcon,
  RotateCcwIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";

import { cn } from "../../lib/utils";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { inboxSession } from "./inboxSession";
import { inboxShortcut } from "./inboxShortcuts";
import { standingInboxDone, undoInbox, useInboxUpdateDone } from "./inboxUpdateDone";

const ICONS = {
  gotIt: <CheckIcon aria-hidden className="size-3.5 shrink-0" />,
  lower: <ArrowDownIcon aria-hidden className="size-3.5 shrink-0" />,
  less: <ThumbsDownIcon aria-hidden className="size-3.5 shrink-0" />,
  more: <ThumbsUpIcon aria-hidden className="size-3.5 shrink-0" />,
};

/**
 * Shows every unexpired Undo independently (never shadowing earlier Undos with `pending.at(-1)`),
 * plus any partial batch failure with a Retry button that replays ONLY failed items.
 */
export function UndoStatus({
  reading,
  keys = false,
}: {
  reading: ForkInboxBriefingEntry | null;
  /** The page has a key for it. */
  keys?: boolean;
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const session = useAtomValue(inboxSession.stateAtom);
  const done = standingInboxDone(
    useInboxUpdateDone((state) => state.done),
    session,
  );
  // The report that is open says it itself, beside the question.
  const isSaid = reading !== null && forkInboxUndoesIn(reading, session);
  const pending = isSaid ? [] : [...session.pending].toReversed();
  const partials = session.partialFailures;
  if (!done && pending.length === 0 && partials.length === 0) return null;

  const key = keys ? inboxShortcut(keybindings, "inbox.undo") : null;
  const kindText = (kind: (typeof session.pending)[number]["kind"]) =>
    ({
      answer: gt`Answered`,
      dismiss: gt`Dismissed`,
      send: gt`Sending`,
      reply: gt`Reply sent`,
      thread: gt`Thread started`,
      more: gt`More like this`,
      less: gt`Less like this`,
      lower: gt`Lower priority`,
      done: gt({ context: "a task the user finished" })`Done`,
    })[kind];

  const latest = pending[0];
  const doneCoversLatest =
    done !== null &&
    latest !== undefined &&
    done.closes.length === latest.closes.length &&
    done.closes.every((id) => latest.closes.includes(id));
  const shownPending = doneCoversLatest ? pending.slice(1) : pending;

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {done && (
        <div
          role="status"
          className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
        >
          {ICONS[done.choice]}
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              className={cn(
                "font-medium text-foreground",
                done.about ? "shrink-0" : "min-w-0 truncate",
              )}
            >
              {done.text}
            </span>
            {done.about && (
              <span dir="auto" className="min-w-0 truncate">
                {done.about}
              </span>
            )}
          </span>
          <Button size="xs" variant="ghost-muted" onClick={() => undoInbox(session)}>
            <Undo2Icon />
            {gt`Undo`}
            {key && <Kbd>{key}</Kbd>}
          </Button>
        </div>
      )}
      {shownPending.map((item, index) => {
        const held = item.held ? gt`Sends when reconnected` : null;
        const said = item.summary ?? held ?? kindText(item.kind);
        const about = item.summary ? (held ?? undefined) : item.label;
        const showKey = !done && index === 0 && key;
        return (
          <div
            key={item.id}
            role="status"
            data-inbox-undo-item={item.id}
            className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
          >
            <span className="flex min-w-0 items-baseline gap-2">
              <span
                className={cn(
                  "font-medium text-foreground",
                  about ? "shrink-0" : "min-w-0 truncate",
                )}
              >
                {said}
              </span>
              {about && (
                <span dir="auto" className="min-w-0 truncate">
                  {about}
                </span>
              )}
            </span>
            <Button size="xs" variant="ghost-muted" onClick={() => inboxSession.undoById(item.id)}>
              <Undo2Icon />
              {gt`Undo`}
              {showKey && <Kbd>{key}</Kbd>}
            </Button>
          </div>
        );
      })}
      {partials.map((failure) => (
        <div
          key={failure.id}
          role="alert"
          data-inbox-partial-failure={failure.id}
          className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
        >
          <AlertCircleIcon aria-hidden className="size-3.5 shrink-0 text-destructive-foreground" />
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            <span className="shrink-0 font-medium text-foreground">{failure.summary}</span>
            {failure.error && (
              <span dir="auto" className="min-w-0 truncate text-muted-foreground">
                {failure.error}
              </span>
            )}
          </span>
          <Button
            size="xs"
            variant="ghost-muted"
            onClick={() => void inboxSession.retryPartial(failure.id)}
          >
            <RotateCcwIcon />
            {gt`Retry`}
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Dismiss failure`}
            onClick={() => inboxSession.dismissPartial(failure.id)}
          >
            <XIcon />
          </Button>
        </div>
      ))}
    </div>
  );
}
