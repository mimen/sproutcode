import { useAtomValue } from "@effect/atom-react";
import type { ForkInboxSessionState } from "@t3tools/client-runtime/state/fork-inbox-session";
import { useGT } from "gt-react";
import { Undo2Icon } from "lucide-react";
import { useEffect } from "react";
import { isEditableFocused } from "../../lib/editableFocus";
import { isMacPlatform } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { inboxSession } from "../inbox/inboxSession";
import { Button } from "../ui/button";

/** The last thing done, where it was an answer to an agent. Later things hide it, as Undo is theirs. */
const lastAnswer = ({ pending }: ForkInboxSessionState) => {
  const last = pending.at(-1);
  return last?.kind === "answer" ||
    last?.kind === "reply" ||
    last?.kind === "send" ||
    last?.kind === "dismiss"
    ? last
    : null;
};

let linesShown = 0;

/** Undo's key, for as long as a line says what it takes back. A text field keeps its own undo. */
export const undoAnswerFromKey = (event: KeyboardEvent) =>
  linesShown > 0 &&
  !isEditableFocused(event.target) &&
  lastAnswer(appAtomRegistry.get(inboxSession.stateAtom)) !== null &&
  inboxSession.undoLatest();

/** What was just answered in a thread, for as long as it can be taken back. */
export function ForkAnswerUndo() {
  const gt = useGT();
  const last = useAtomValue(inboxSession.stateAtom, lastAnswer);
  const isShown = last !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the app's undo key, outside React, acts on this line only while it is on screen
  useEffect(() => {
    if (!isShown) return;
    linesShown += 1;
    return () => {
      linesShown -= 1;
    };
  }, [isShown]);
  if (!last) return null;
  const done = {
    answer: gt`Answered`,
    reply: gt`Reply sent`,
    send: gt`Sending`,
    dismiss: gt`Dismissed`,
  }[last.kind as "answer" | "reply" | "send" | "dismiss"];
  return (
    <div
      role="status"
      data-fork-answer-line
      className="flex min-w-0 items-center gap-2 ps-4 pe-2 py-0.5 text-xs text-muted-foreground"
    >
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="shrink-0 font-medium text-foreground">
          {last.held ? gt`Sends when reconnected` : done}
        </span>
        <span dir="auto" className="min-w-0 truncate">
          {last.label}
        </span>
      </span>
      <Button
        type="button"
        size="xs"
        variant="ghost-muted"
        title={isMacPlatform(navigator.platform) ? "⌘Z" : "Ctrl+Z"}
        onClick={() => inboxSession.undoLatest()}
      >
        <Undo2Icon />
        {gt`Undo`}
      </Button>
    </div>
  );
}
