import { useGT } from "gt-react";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { create } from "zustand";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { findRevealRef } from "./markdownFindContext";

/** About four lines of a context. */
const FOLDED_HEIGHT = 96;
/** Folding less than two lines away would save nothing. */
const FOLDS_FROM = FOLDED_HEIGHT + 48;

/** A guess for a row not measured yet, so that most are drawn once. */
const LONG_TEXT = 420;

/** Which ones were too tall when last drawn. */
const measured = new Map<string, boolean>();

/** Kept apart from the rows, which leave the page when they scroll away. */
const useUnfolded = create<Readonly<Record<string, boolean>>>(() => ({}));

/** A context nobody has to act on any more, cut to its first lines. Find still reaches the rest. */
export function ForkFoldedContext({
  id,
  isFoldable,
  text,
  children,
}: {
  id: string;
  text: string;
  /** False while the request is open, which always shows in full. */
  isFoldable: boolean;
  children: ReactNode;
}) {
  const gt = useGT();
  const isUnfolded = useUnfolded((all) => all[id] === true);
  const setUnfolded = (unfolded: boolean) => useUnfolded.setState({ [id]: unfolded });
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [isLong, setIsLong] = useState(() => measured.get(id) ?? text.length > LONG_TEXT);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- how tall the text is depends on the laid-out DOM
  useLayoutEffect(() => {
    if (!content || !isFoldable) return;
    const measure = () => {
      const isTall = content.offsetHeight > FOLDS_FROM;
      measured.set(id, isTall);
      setIsLong(isTall);
    };
    measure();
    return observeResize(content, measure);
  }, [content, id, isFoldable]);
  const canFold = isFoldable && isLong;
  const isFolded = canFold && !isUnfolded;
  return (
    <>
      <div
        ref={findRevealRef(() => useUnfolded.setState({ [id]: true }))}
        data-thread-find-text="true"
        data-thread-find-fold={isFolded ? "" : undefined}
        className={cn("pt-0.5 wrap-anywhere", isFolded && "overflow-hidden mask-b-from-50%")}
        style={isFolded ? { maxHeight: FOLDED_HEIGHT } : undefined}
      >
        <div ref={setContent}>{children}</div>
      </div>
      {canFold && (
        <button
          type="button"
          aria-expanded={!isFolded}
          data-scroll-anchor-ignore
          onClick={() => setUnfolded(isFolded)}
          className="mt-1 rounded text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {isFolded ? gt`Show more` : gt`Show less`}
        </button>
      )}
    </>
  );
}
