import { useGT } from "gt-react";
import { CornerDownRightIcon, XIcon } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { useForkInputColor } from "./forkInputColor";

/** The question a reply goes to, and the way out of replying to it. */
export function ForkReplyTarget(props: { topic: string; onShow: () => void; onClear: () => void }) {
  const gt = useGT();
  const color = useForkInputColor();
  return (
    <div className="flex min-w-0 items-center gap-1 ps-4 pe-2 text-sm">
      <button
        type="button"
        className={cn(
          "flex min-w-0 items-center gap-1.5 rounded py-1 font-medium focus-visible:outline-2 focus-visible:outline-ring",
          color,
        )}
        onClick={props.onShow}
      >
        <CornerDownRightIcon aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{gt`Reply to ${{ topic: props.topic }}`}</span>
      </button>
      <div className="min-w-0 flex-1" />
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label={gt`Stop replying to this question`}
        title={gt`Stop replying to this question`}
        onClick={props.onClear}
      >
        <XIcon />
      </Button>
    </div>
  );
}
