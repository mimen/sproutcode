// fork: access-card. The card on the composer: its fields scroll between its name and its buttons, and
// the one being filled in stays in sight.
import { type ComponentRef, createContext, type ReactNode, use, useEffect, useRef } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";

import { keepsDrag } from "./useCardWriting";

/** On the composer the panel around it is the card, and has its name. */
export const AccessOnComposer = createContext(false);

type Field = ComponentRef<typeof View>;
const Reveal = createContext<((field: Field | null) => void) | null>(null);
/** Over a field there is its name, and under it the edge of its row. */
const ROOM = { above: 30, below: 12 };

export function AccessScroll({ children }: { readonly children: ReactNode }) {
  const scroller = useRef<ScrollViewInstance>(null);
  const frame = useRef<Field>(null);
  const field = useRef<Field | null>(null);
  const offset = useRef(0);
  const look = () =>
    frame.current?.measureInWindow((_x, top, _width, height) =>
      field.current?.measureInWindow((_fieldX, fieldTop, _fieldWidth, fieldHeight) => {
        const under = fieldTop + fieldHeight + ROOM.below - (top + height);
        const over = fieldTop - ROOM.above - top;
        const by = under > 0 ? Math.min(under, over) : Math.min(over, 0);
        if (Math.abs(by) > 1)
          scroller.current?.scrollTo({ y: Math.max(0, offset.current + by), animated: true });
      }),
    );
  return (
    // It gets lower as the keyboard comes up, and then the field has to be looked for again.
    <View ref={frame} collapsable={false} className="shrink" onLayout={look}>
      <ScrollView
        ref={scroller}
        style={{ flexGrow: 0 }}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => {
          offset.current = nativeEvent.contentOffset.y;
        }}
        onTouchStart={keepsDrag}
      >
        <Reveal
          value={(next) => {
            field.current = next;
            look();
          }}
        >
          {children}
        </Reveal>
      </ScrollView>
    </View>
  );
}

/** Around a field, which is brought into sight while it is filled in. */
export function AccessFieldInSight({ children }: { readonly children: ReactNode }) {
  const reveal = use(Reveal);
  const field = useRef<Field>(null);
  return (
    <View
      ref={field}
      collapsable={false}
      onFocus={() => reveal?.(field.current)}
      onBlur={() => reveal?.(null)}
    >
      {children}
    </View>
  );
}

/** How the card on the composer takes the keyboard from a reply box that has it. */
let takeKeyboard: (() => void) | null = null;
export const focusAccessField = () => takeKeyboard?.();
export function useAccessFocus(focus: (() => void) | null) {
  const isOnComposer = use(AccessOnComposer);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the reply box, which is no parent of this card, hands it the keyboard
  useEffect(() => {
    if (!isOnComposer || !focus) return;
    takeKeyboard = focus;
    return () => {
      if (takeKeyboard === focus) takeKeyboard = null;
    };
  }, [isOnComposer, focus]);
}
