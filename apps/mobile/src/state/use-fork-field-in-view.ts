// fork: access-card
import {
  type ComponentRef,
  createContext,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useRef,
} from "react";
import { Keyboard, type View } from "react-native";

import { appAtomRegistry } from "./atom-registry";
import { feedScrollers, typingCardAtom } from "./fork-card-typing";
import { settleField } from "./forkFieldInView";

/** How a page around a card scrolls, and how much of its lower edge a bar on the keyboard covers. */
export const PageScroller = createContext<{
  readonly scroll: (by: number) => void;
  readonly covered: number;
} | null>(null);

/**
 * Keeps a card's field in view while someone types in it. In a thread the composer makes room, as
 * it does for a draft. On a page the reply bar stays on the keyboard.
 */
export function useForkFieldInView(
  threadKey: string,
  cardId: string,
  field: RefObject<ComponentRef<typeof View> | null>,
) {
  const page = use(PageScroller);
  const stops = useRef<ReadonlyArray<() => void>>([]);
  const coveredFrom = useEffectEvent(() => {
    const keyboard = Keyboard.metrics();
    return keyboard ? keyboard.screenY - (page?.covered ?? 0) : null;
  });
  const scroll = useEffectEvent((by: number) =>
    page ? page.scroll(by) : feedScrollers.get(threadKey)?.(by),
  );
  const stop = () => {
    for (const each of stops.current) each();
    stops.current = [];
    const typing = typingCardAtom(threadKey);
    if (appAtomRegistry.get(typing) === cardId) appAtomRegistry.set(typing, null);
  };
  const stopHere = useEffectEvent(stop);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a field that leaves the card while focused never reports a blur
  useEffect(() => () => stopHere(), []);
  const start = () => {
    stop();
    if (!page) appAtomRegistry.set(typingCardAtom(threadKey), cardId);
    let settling: (() => void) | undefined;
    const settle = () => {
      settling?.();
      settling = settleField({
        measure: (then) =>
          field.current?.measureInWindow((_x, y, _width, height) =>
            then({ top: y, bottom: y + height }),
          ),
        coveredFrom,
        scroll,
      });
    };
    const shown = Keyboard.addListener("keyboardDidShow", settle);
    stops.current = [() => shown.remove(), () => settling?.()];
    if (Keyboard.isVisible()) settle();
  };
  /** For a field that gets taller while someone types in it. */
  const grew = () => {
    if (stops.current.length > 0) start();
  };
  return { start, stop, grew };
}
