import { cn } from "../../lib/utils";

/**
 * One row's piece of a guide line, as high as the row it is positioned in. The line is filled and the
 * curve begins beside it: two strokes on the same pixels, or a border with a round corner, leave darker
 * and lighter spots along the line at a zoom that is not a whole number.
 */
export function ForkRailBranch(props: {
  readonly last: boolean;
  /** Where the line stands, and its colour. */
  readonly className: string;
}) {
  const { last } = props;
  return (
    <span
      aria-hidden
      className={cn("pointer-events-none absolute inset-y-0 w-2 opacity-20", props.className)}
    >
      <span
        className={cn(
          "absolute start-0 top-0 w-px bg-current",
          last ? "bottom-[calc(50%+4px)]" : "bottom-0",
        )}
      />
      {/* Cut off where the line is, except in the last one, which turns into the curve. */}
      <svg
        viewBox={last ? "0 0 8 4" : "1 0 7 4"}
        preserveAspectRatio="none"
        fill="none"
        stroke="currentColor"
        className={cn(
          "absolute end-0 bottom-1/2 h-1 rtl:-scale-x-100",
          last ? "w-full" : "w-[calc(100%-1px)]",
        )}
      >
        <path d="M.5-.5a4 4 0 0 0 4 4H8" />
      </svg>
    </span>
  );
}
