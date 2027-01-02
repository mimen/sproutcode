// fork: inbox. Whether the user writes in a field of the card on the composer, whatever the card is for.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type GestureResponderEvent, Keyboard } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

let isInField = false;
/** Puts the keyboard away if it is up for a field of the card, and not for any other. */
export const leaveCardField = () => {
  if (isInField) Keyboard.dismiss();
};
export const isInCardField = () => isInField;
/** A drag that starts here scrolls or selects, so the card does not take it. */
export const keepsDrag = (event: GestureResponderEvent) => event.stopPropagation();

/**
 * Whether the user writes in one of the card's fields. The reply box is away for that long. With a
 * hardware keyboard nothing takes its room, so it stays.
 */
export function useCardWriting(onWriting: ((isWriting: boolean) => void) | undefined) {
  const hasKeyboard = useKeyboardState((state) => state.isVisible);
  const [field, setField] = useState<string | null>(null);
  const [isLate, setLate] = useState(false);
  const [rests, setRests] = useState(0);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isWriting = field !== null && (hasKeyboard || !isLate);
  const tell = useEffectEvent((next: boolean) => onWriting?.(next));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a keyboard that is not on screen soon after the focus is not coming
  useEffect(() => {
    if (field === null) return;
    const timer = setTimeout(() => setLate(true), 700);
    return () => clearTimeout(timer);
  }, [field]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a field that goes with its card never reports a blur
  useEffect(() => () => void (isInField = false), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a field that goes with its card never reports a blur
  useEffect(() => {
    if (!isWriting) return;
    tell(true);
    return () => {
      setRests((count) => count + 1);
      tell(false);
    };
  }, [isWriting]);
  return {
    isWriting,
    /** How often the user stopped writing. */
    rests,
    /** For a field with this name. Going from one to the next is one stretch of writing. */
    watch: (name: string) => ({
      onFocus: () => {
        isInField = true;
        clearTimeout(leaving.current);
        setLate(false);
        setField(name);
      },
      onBlur: () => {
        isInField = false;
        clearTimeout(leaving.current);
        leaving.current = setTimeout(() => setField((now) => (now === name ? null : now)), 50);
      },
    }),
  };
}
