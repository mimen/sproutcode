import { cn } from "../../lib/utils";

/** lucide's scroll, redrawn on whole pixels: at this size its own lines run together. */
function RuleIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-2.5 shrink-0"
    >
      <path d="M2.5 7.5v-5a1 1 0 0 0-2 0v1h2M1.5 1.5H7a1 1 0 0 1 1 1V6" />
      <path d="M2.5 7.5a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1v-1h-5v1a1 1 0 0 1-2 0M4.5 3.5h1.5" />
    </svg>
  );
}

// No color of the app stands for a rule, so these two are its own.
const INK =
  "[--rule-ink:#684393] [--rule-tint:#895ACB] dark:[--rule-ink:#D6BAFA] dark:[--rule-tint:#B48BEF]";

/** Fork: how a rule looks wherever it is named. `inert` is the one over its own details. */
export function RuleBadge(props: {
  name: string;
  stopped?: boolean;
  stoppedLabel: string;
  count?: number | undefined;
  inert?: boolean;
}) {
  const { stopped = false, count = 1, inert = false } = props;
  return (
    <span
      data-rule-badge=""
      className={cn(
        // oxlint-disable-next-line shadcn/no-arbitrary-values -- a small tag beside the words, between two sizes of the scale
        "inline-flex h-4 max-w-60 items-center gap-0.75 rounded-full border ps-1 pe-1.5 font-sans text-[10.5px]/none font-medium whitespace-nowrap no-underline transition-colors",
        INK,
        stopped
          ? "border-foreground/26 text-muted-foreground"
          : "border-(--rule-tint)/36 bg-(--rule-tint)/10 text-(--rule-ink) dark:border-(--rule-tint)/40 dark:bg-(--rule-tint)/14",
        !inert &&
          "group-focus-visible/rule:border-ring group-focus-visible/rule:ring-1 group-focus-visible/rule:ring-ring group-focus-visible/rule:ring-inset",
        !inert &&
          (stopped
            ? "group-hover/rule:bg-foreground/5 group-data-popup-open/rule:bg-foreground/5"
            : "group-hover/rule:border-(--rule-tint)/70 group-hover/rule:bg-(--rule-tint)/20 group-active/rule:bg-(--rule-tint)/28 group-data-popup-open/rule:border-(--rule-tint)/70 group-data-popup-open/rule:bg-(--rule-tint)/20"),
      )}
    >
      <RuleIcon />
      <span
        dir="auto"
        className={cn("min-w-0 truncate", stopped && "line-through decoration-foreground/55")}
      >
        {props.name}
      </span>
      {count > 1 && <span className="tabular-nums">×{count}</span>}
      {stopped && <span className="ps-0.5 text-3xs/none font-normal">{props.stoppedLabel}</span>}
    </span>
  );
}
