import { cn } from "../../lib/utils";

/** One row's piece of a guide line: a rounded elbow, and the line on to the next row unless last. */
export function ForkRailBranch(props: {
  readonly last: boolean | undefined;
  readonly className: string | undefined;
  readonly elbowClassName: string;
}) {
  return (
    <>
      {props.last ? null : (
        <span className={cn("absolute inset-y-0 w-px bg-current", props.className)} />
      )}
      <span
        className={cn(
          "absolute top-0 rounded-es border-s border-b border-current",
          props.elbowClassName,
          props.className,
        )}
      />
    </>
  );
}
