import { useEffect } from "react";

import { observeResize } from "../../lib/observeResize";

/**
 * Fork: keeps the picked answer whole in a list that scrolls. Picked by a key, from a note that came
 * back, or left behind as the reply box grew, it can be out of view while the arrow names it.
 */
export function usePickInView(answers: HTMLElement | null, picked: string | undefined) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- where a row is, and when the list gets lower, is known only to the laid-out DOM
  useEffect(() => {
    if (!answers || picked === undefined) return;
    const row = answers.querySelector<HTMLElement>('[role=group] button[aria-pressed="true"]');
    const list = row?.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
    if (!row || !list) return;
    // The list gets lower, or its rows wrap and get taller.
    return observeResize([list, row.closest<HTMLElement>("[role=group]")!], () => {
      const [top, bottom] = [row.getBoundingClientRect(), list.getBoundingClientRect()];
      // Only its own list, never the page around it.
      if (top.top < bottom.top) list.scrollTop += top.top - bottom.top - 8;
      else if (top.bottom > bottom.bottom) list.scrollTop += top.bottom - bottom.bottom + 8;
    });
  }, [answers, picked]);
}
