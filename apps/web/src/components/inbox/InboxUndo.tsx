import { useAtomValue } from "@effect/atom-react";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { forkInboxUndoesIn } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { useGT } from "gt-react";
import { Undo2Icon } from "lucide-react";

import { isMacPlatform } from "../../lib/utils";
import { Button } from "../ui/button";
import { inboxSession } from "./inboxSession";

/** One line about what was just done, for as long as it can be taken back. */
export function UndoStatus({ reading }: { reading: ForkInboxBriefingEntry | null }) {
  const gt = useGT();
  const latest = useAtomValue(inboxSession.stateAtom, (state) => state.pending.at(-1));
  // The report that is open says it itself, beside the question.
  const said = useAtomValue(
    inboxSession.stateAtom,
    (state) => reading !== null && forkInboxUndoesIn(reading, state),
  );
  // An update marked less offers its own Undo, in its row.
  if (!latest || said || latest.kind === "less") return null;
  const text = {
    answer: gt`Answered`,
    dismiss: gt`Dismissed`,
    send: gt`Sending`,
    reply: gt`Reply sent`,
    thread: gt`Thread started`,
    more: gt`More like this`,
    lower: gt`Lower priority`,
    done: gt({ context: "a task the user finished" })`Done`,
  }[latest.kind];
  return (
    <div role="status" className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <span dir="auto" className="min-w-0 truncate">
        {latest.held ? gt`Sends when reconnected` : text} · {latest.label}
      </span>
      <Button
        size="xs"
        variant="outline"
        title={isMacPlatform(navigator.platform) ? "⌘Z" : "Ctrl+Z"}
        onClick={() => inboxSession.undoLatest()}
      >
        <Undo2Icon />
        {gt`Undo`}
      </Button>
    </div>
  );
}
