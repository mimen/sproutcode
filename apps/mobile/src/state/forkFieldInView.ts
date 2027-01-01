// fork: access-card. Keeps the field someone types in between the header and what covers the page.

export interface FieldPlace {
  readonly top: number;
  readonly bottom: number;
}

/** What the header covers, with the status bar. */
export const HEADER = 120;
const GAP = 16;
const PAUSE_MS = 250;

/** How far the page has to move, or 0 where the whole field can be seen. */
export const fieldShift = ({ top, bottom }: FieldPlace, covered: number) => {
  const by = bottom + GAP - covered;
  return by > 1 || (top < HEADER && by < -1) ? by : 0;
};

/**
 * Moves the page until the field stays in view, and returns a way to stop. It looks again after
 * each move: while the keyboard lifts a list, the list does not yet know its own position, so the
 * first move can be off by the whole keyboard.
 */
export function settleField(input: {
  readonly measure: (then: (place: FieldPlace) => void) => void;
  /** Where the keyboard, or a bar on top of it, begins. Null without one. */
  readonly coveredFrom: () => number | null;
  readonly scroll: (by: number) => void;
}): () => void {
  let looksLeft = 12;
  let still = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = () =>
    input.measure((place) => {
      const covered = input.coveredFrom();
      if (stopped || covered === null) return;
      const by = fieldShift(place, covered);
      if (by === 0) still += 1;
      else {
        still = 0;
        input.scroll(by);
      }
      looksLeft -= 1;
      if (still < 2 && looksLeft > 0) timer = setTimeout(look, PAUSE_MS);
    });
  look();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
