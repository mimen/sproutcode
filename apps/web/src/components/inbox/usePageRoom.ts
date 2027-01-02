import { useLayoutEffect, useState } from "react";

import { observeResize } from "../../lib/observeResize";

/** What the answers keep, which is one and a half of them. The rest scrolls. */
const ANSWERS = 104;

/**
 * Fork: what has to be seen on an item's page comes first, and the answers below take what is left,
 * down to a few of them. Returns the height left for the hours of a calendar on it, where it has
 * one. Neither height counts in what it is made from, so one measurement settles it.
 */
export function usePageRoom(card: HTMLElement | null) {
  const [room, setRoom] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- what the page and the reply box leave for the day is known only to the laid-out DOM
  useLayoutEffect(() => {
    const page = card?.closest<HTMLElement>("[data-inbox-page]");
    const about = page?.querySelector<HTMLElement>("[data-inbox-about]");
    const reply = page?.querySelector<HTMLElement>("[data-inbox-reply]");
    if (!card || !page || !about || !reply) return;
    const measure = () => {
      const days = card.querySelector<HTMLElement>("[data-inbox-hours]");
      const list = reply.querySelector<HTMLElement>("[data-fork-card-scroll]");
      const all = list?.querySelector<HTMLElement>("[data-fork-answers]")?.offsetHeight ?? 0;
      const left =
        page.clientHeight -
        (about.offsetHeight - (days?.offsetHeight ?? 0)) -
        (reply.offsetHeight - (list?.offsetHeight ?? 0));
      // They never get more than the panel gives any question.
      setRoom(left - Math.min(all, 384, window.innerHeight * 0.4));
      page.style.setProperty(
        "--fork-answers-room",
        `${Math.max(ANSWERS, left - (days?.offsetHeight ?? 0))}px`,
      );
    };
    measure();
    const stop = observeResize([page, about, reply], measure);
    return () => {
      stop();
      page.style.removeProperty("--fork-answers-room");
    };
  }, [card]);
  return room;
}
