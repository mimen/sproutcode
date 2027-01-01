import { useRef, useState } from "react";
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  useWindowDimensions,
} from "react-native";

import { useBarOverlap } from "../../components/ui/useBarInset";

/** From where the reply box starts to the end of the screen, and one line of what is over it. */
const COVERED = 142;
/** From the last answer's Undo down to the end of the screen, and how tall the Undo is. */
const UNDO_BOTTOM = 106;
const undoHeight = (fontScale: number) => 16 + 36 * Math.max(1, fontScale);
/** The foot of a card, which has the way to answer it. */
const CARD_FOOT = 60;

/** Whether a place on the page is still below what is on screen, and the way down to it. */
export function useInboxJump() {
  const ref = useRef<ScrollViewInstance>(null);
  const bar = useBarOverlap();
  const { height, fontScale } = useWindowDimensions();
  /** Where the page is from the lower edge of the bar, which its content starts under. */
  const offset = useRef(-bar);
  const place = useRef<{ readonly top: number; readonly seenAt: number } | null>(null);
  const [below, setBelow] = useState(false);
  const look = () => {
    if (place.current) setBelow(place.current.seenAt > offset.current + height - COVERED);
  };
  const move = (y: number) => ref.current?.scrollTo({ y: y + bar, animated: true });
  const scrollTo = (top: number) => move(top - bar - 12);
  return {
    ref,
    below,
    scrollTo,
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = nativeEvent.contentOffset.y - bar;
      look();
    },
    /** Where it is, as laid out. It counts as seen once `lead` of it is on screen. */
    setPlace: (top: number, lead = 0) => {
      place.current = { top, seenAt: top + lead };
      look();
    },
    /** Moves the page just enough where the Undo would lie over the foot of the card ending here. */
    clearUndo: (cardBottom: number) => {
      const undoBottom = height - UNDO_BOTTOM;
      const undoTop = undoBottom - undoHeight(fontScale);
      const bottom = cardBottom - offset.current;
      if (bottom > undoTop && bottom - CARD_FOOT < undoBottom) move(cardBottom - undoTop + 8);
    },
    /** Moves the page just enough to see what ends here. */
    reveal: (bottom: number) => {
      const seen = height - COVERED;
      if (bottom > offset.current + seen) move(bottom - seen + 8);
    },
    show: () => {
      if (place.current) scrollTo(place.current.top);
    },
  };
}
