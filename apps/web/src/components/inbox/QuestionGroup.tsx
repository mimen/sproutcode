import {
  enterForkGroup,
  type ForkGroupDraft,
  type ForkQuestionGroup,
  readForkGroup,
  startForkGroup,
} from "@t3tools/client-runtime/state/fork-question-group";
import { useEffect, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { spendInboxClicks } from "./inboxClicks";

/** Where the card is in a group, from its second question on. */
export interface QuestionGroupPlace {
  readonly at: number;
  readonly of: number;
  readonly onBack: () => void;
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
    const to = by === -1 ? reading.back : on?.type === "next" ? on.to : null;
    if (to === null || isTooLong) return false;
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
    place:
      reading.back === null || reading.count === null
        ? undefined
        : ({ ...reading.count, onBack: () => open(reading.back!) } satisfies QuestionGroupPlace),
  };
}
