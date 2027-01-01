import {
  enterForkGroup,
  type ForkGroupDraft,
  type ForkQuestionGroup,
  readForkGroup,
  startForkGroup,
} from "@t3tools/client-runtime/state/fork-question-group";
import { useGT } from "gt-react";
import { CheckIcon, MinusIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { spendInboxClicks } from "./inboxClicks";

type Reading = ReturnType<typeof readForkGroup>;

/** What the card draws of a group around its open question. */
export interface QuestionGroupRows extends Pick<Reading, "before" | "next"> {
  readonly onOpen: (key: string) => void;
}

const PICKED_OPTION = '[data-inbox-question] [role="group"] button[aria-pressed="true"]';

/**
 * Fork: questions answered one after the other on one card, whatever they are about. This holds which
 * one is open and what moves on from it. The answers are in `draft`, where the card keeps them.
 */
export function useQuestionGroup(input: {
  group: ForkQuestionGroup;
  draft: ForkGroupDraft;
  hasFiles: boolean;
  /** How long the words on the first question and on any after it may be. */
  limits: { readonly first: number; readonly after: number };
  onSend: () => void;
}) {
  const { group, draft, hasFiles } = input;
  const [at, setAt] = useState(() => startForkGroup(group, draft));
  /** Whether the box takes the focus with the question that opened last. */
  const [focusesBox, setFocusesBox] = useState(false);
  const reading = readForkGroup(group, draft, at);
  const on = enterForkGroup(group, draft, at, hasFiles);
  const words = draft[reading.open.key]?.customAnswer ?? "";
  const limit = reading.isFirst ? input.limits.first : input.limits.after;
  const isTooLong = words.trim().length > limit;

  const open = (key: string) => {
    // A second press of what moved on must not answer, skip or send the next one.
    spendInboxClicks(window, true);
    const { card } = readForkGroup(group, draft, key).open;
    const isInBox = Boolean(document.activeElement?.closest('[data-testid="composer-editor"]'));
    // Options are picked with bare numbers as long as the box is not in use.
    setFocusesBox(isInBox || card.options.length === 0);
    setAt(key);
  };
  const enter = () => {
    if (isTooLong || !on) return;
    if (on.type === "next") open(on.to);
    else input.onSend();
  };
  /** Up and down from the edges of the box, which answers and sends nothing. */
  const step = (by: 1 | -1) => {
    const to = by === -1 ? reading.before.at(-1)?.key : on?.type === "next" ? on.to : undefined;
    if (to === undefined || isTooLong) return false;
    open(to);
    return true;
  };

  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.defaultPrevented) return;
    if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
    const { target } = event;
    // On an option that is picked Enter would let go of it. Anywhere else a button is its own.
    const isOption = target instanceof Element && target.closest(PICKED_OPTION) !== null;
    if (target !== document.body && !isOption) return;
    event.preventDefault();
    event.stopPropagation();
    enter();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Enter moves on from a picked option as well, and after a number key no element has the focus
  useEffect(() => {
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onKeyDown]);

  return {
    open: reading.open,
    isFirst: reading.isFirst,
    /** Enter goes to another question rather than out. */
    hasNext: on?.type === "next",
    canEnter: on !== null && !isTooLong,
    words,
    /** The limit its words are over. */
    over: isTooLong ? limit : null,
    focusesBox,
    enter,
    step,
    rows: { before: reading.before, next: reading.next, onOpen: open } satisfies QuestionGroupRows,
  };
}

const ROW = "mx-2 flex min-h-8 items-center gap-1.5 rounded-md px-2 py-1 text-start text-sm";
const NAME = "w-32 shrink-0 truncate text-muted-foreground max-sm:w-28";

/** What was answered so far, a line each, to go back to. */
export function GroupBefore({ before, onOpen }: QuestionGroupRows): ReactNode {
  const gt = useGT();
  if (before.length === 0) return null;
  return (
    <ul
      aria-label={gt`Your answers so far`}
      data-group-before
      className="border-b border-border/60 py-1"
    >
      {before.map(({ key, label, answer }) => {
        const Mark = answer === null ? MinusIcon : CheckIcon;
        return (
          <li key={key} className="flex">
            <button
              type="button"
              onClick={() => onOpen(key)}
              className={cn(
                ROW,
                "min-w-0 flex-1 cursor-pointer outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              )}
            >
              <Mark
                aria-hidden
                className={cn(
                  "size-3.5 shrink-0",
                  answer === null ? "text-muted-foreground" : "text-success-foreground",
                )}
              />
              {label !== null && (
                <span dir="auto" className={NAME}>
                  {label}
                </span>
              )}
              <span
                dir="auto"
                className={cn(
                  "min-w-0 flex-1 truncate tabular-nums",
                  answer === null && "text-muted-foreground",
                )}
              >
                {answer ?? gt`Skipped`}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** What is asked after the open question, by name. */
export function GroupNext({ next }: QuestionGroupRows): ReactNode {
  const gt = useGT();
  if (next.length === 0) return null;
  return (
    <div data-group-next className="mt-1 border-t border-border/60 py-1">
      <p className={cn(ROW, "text-muted-foreground")}>
        <span aria-hidden className="size-3.5 shrink-0" />
        <span className={NAME}>{gt({ context: "the questions that follow" })`Next`}</span>
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {next.join(", ")}
        </span>
      </p>
    </div>
  );
}
