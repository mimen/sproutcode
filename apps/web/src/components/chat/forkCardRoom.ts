import { type CSSProperties, useLayoutEffect, useState } from "react";
import { observeResize } from "../../lib/observeResize";

/** What stays free above the card, so that its header is never cut off. */
const GAP_ABOVE = 24;

/**
 * How tall the scrolling part of a card on the composer can be, as `--fork-card-room`. `content` is
 * inside an element with `data-fork-card-scroll`. A long reply, a terminal or a low window all take
 * from it.
 */
export function useForkCardRoom(content: HTMLElement | null, isOnComposer: boolean) {
  const [room, setRoom] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the room above the composer is known only to the laid-out DOM
  useLayoutEffect(() => {
    const area = content?.closest<HTMLElement>("[data-fork-card-scroll]");
    const overlay = area?.closest<HTMLElement>("[data-chat-composer-overlay]");
    const chat = overlay?.parentElement;
    if (!isOnComposer || !area || !overlay || !chat) return;
    const measure = () =>
      setRoom(chat.clientHeight - (overlay.offsetHeight - area.offsetHeight) - GAP_ABOVE);
    measure();
    return observeResize([chat, overlay], measure);
  }, [content, isOnComposer]);
  return room === null
    ? undefined
    : ({ "--fork-card-room": `${Math.max(room, 0)}px` } as CSSProperties);
}
