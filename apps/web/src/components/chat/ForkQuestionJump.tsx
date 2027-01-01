import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { TurnItemId } from "@t3tools/contracts/baseSchemas";
import { use, useEffect } from "react";
import { useStableCallback } from "../../hooks/useStableCallback";
import type { useForkInboxTargets } from "./ForkInboxJump";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import { revealForkAgentRow } from "./forkAgentView";
import { useForkChatPlace } from "./forkChatPlace";
import { ForkQuestionsContext } from "./useForkQuestions";

/** The top of the list is faded out. */
const FADE = 16;

/** Scrolls to the request that was opened, which only the list can do. */
export function ForkQuestionJump({
  rows,
  jumps,
  viewport,
}: {
  rows: readonly MessagesTimelineRow[];
  jumps: ReturnType<typeof useForkInboxTargets>;
  viewport: HTMLElement | null;
}) {
  const questions = use(ForkQuestionsContext);
  const asked = useForkChatPlace((state) => state.place);
  const here =
    asked !== null &&
    asked.threadRef.threadId === questions?.threadRef?.threadId &&
    asked.threadRef.environmentId === questions.threadRef.environmentId &&
    viewport !== null &&
    rows.length > 0;
  /** One step toward the place. Returns where it is, or null when it cannot be reached from here. */
  const approach = useStableCallback((itemId: string) => {
    const target = jumps.targets.get("work:" + itemId) ?? jumps.targets.get(itemId);
    if (!target) {
      // The next step finds one that a filter left out.
      if (asked && revealForkAgentRow(scopedThreadKey(asked.threadRef), itemId) === "revealed")
        return Number.NaN;
      jumps.load?.({ itemId: itemId as TurnItemId });
      return null;
    }
    const id = rows[target.index]?.id;
    const row = id && viewport?.querySelector(`[data-timeline-row-id="${CSS.escape(id)}"]`);
    if (row && viewport) {
      const top = row.getBoundingClientRect().top;
      const bounds = viewport.getBoundingClientRect();
      if (top >= bounds.top + FADE && top < bounds.top + bounds.height / 2) return top;
    }
    jumps.jump(target.index);
    return row ? row.getBoundingClientRect().top : Number.NaN;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the composer, the Requests box or another page named a place that only this list can scroll to
  useEffect(() => {
    if (!here || !asked) return;
    // A thread that just opened still scrolls to its end, and a request that opens makes the
    // composer taller, so once is not enough. One near the end stops short, and stays there.
    let settled = 0;
    let last: number | null = null;
    let steps = 0;
    const timer = setInterval(() => {
      const top = approach(asked.itemId);
      settled = top === null || top === last ? settled + 1 : 0;
      last = top;
      steps += 1;
      if (settled < 3 && steps < 25) return;
      clearInterval(timer);
      useForkChatPlace.setState((state) => (state.place === asked ? { place: null } : state));
    }, 100);
    return () => clearInterval(timer);
  }, [here, asked, approach]);

  return null;
}
