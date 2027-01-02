import { useAtomValue } from "@effect/atom-react";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { forkInboxUndoesIn } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { forkInboxTogetherLabel } from "@t3tools/client-runtime/state/fork-inbox-text";
import { useGT, useMessages } from "gt-react";
import { ArrowDownIcon, CheckIcon, ThumbsDownIcon, ThumbsUpIcon, Undo2Icon } from "lucide-react";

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

/** One line about what was just done, for as long as it can be taken back. */
export function UndoStatus({
  reading,
  keys = false,
  together,
}: {
  reading: ForkInboxBriefingEntry | null;
  /** The page has a key for it. */
  keys?: boolean;
  /** Only, or never, what was done to several at once. Beside each other, the list says that. */
  together?: boolean | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const session = useAtomValue(inboxSession.stateAtom);
  const done = standingInboxDone(
    useInboxUpdateDone((state) => state.done),
    session,
  );
  const latest = session.pending.at(-1);
  // The report that is open says it itself, beside the question.
  const isSaid = reading !== null && forkInboxUndoesIn(reading, session);
  if (!done && (!latest || isSaid)) return null;
  if (together !== undefined && together !== (!done && latest?.together !== undefined)) return null;
  const text =
    latest &&
    {
      answer: gt`Answered`,
      dismiss: gt`Dismissed`,
      send: gt`Sending`,
      reply: gt`Reply sent`,
      thread: gt`Thread started`,
      more: gt`More like this`,
      less: gt`Less like this`,
      lower: gt`Lower priority`,
      snooze: gt`Snoozed`,
      done: gt({ context: "a task the user finished" })`Done`,
    }[latest.kind];
  const held = latest?.held ? gt`Sends when reconnected` : null;
  const said = done ? done.text : (held ?? (latest && forkInboxTogetherLabel(latest, m)) ?? text);
  const about = done ? (held ?? done.about) : latest?.label;
  const key = keys ? inboxShortcut(keybindings, "inbox.undo") : null;
  return (
    <div role="status" className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      {done && ICONS[done.choice]}
      <span className="flex min-w-0 items-baseline gap-2">
        <span
          className={cn("font-medium text-foreground", about ? "shrink-0" : "min-w-0 truncate")}
        >
          {said}
        </span>
        {about && (
          <span dir="auto" className="min-w-0 truncate">
            {about}
          </span>
        )}
      </span>
      <Button size="xs" variant="ghost-muted" onClick={() => undoInbox(session)}>
        <Undo2Icon />
        {gt`Undo`}
        {key && <Kbd>{key}</Kbd>}
      </Button>
    </div>
  );
}
