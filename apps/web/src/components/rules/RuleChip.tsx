import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { useRef, useState } from "react";

import { useMediaQuery } from "../../hooks/useMediaQuery";
import { type ForkRulePlace, useForkRule, useForkRuleLook } from "../../state/forkRules";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Sheet, SheetPopup, SheetTitle } from "../ui/sheet";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { RuleBadge } from "./RuleBadge";
import { RuleDetails } from "./RuleDetails";

function RulePreview({ place }: { place: ForkRulePlace }) {
  const rule = useForkRule(place).data;
  return rule ? <span dir="auto">“{(rule.before ?? rule).words}”</span> : null;
}

/** Fork: the rule an agent names beside what it did. Pressing it shows the rule, and can stop it. */
export function RuleChip(props: {
  environmentId: EnvironmentId;
  ruleId: string;
  name: string;
  /** Where it does not stand in the reply itself. */
  messageId?: string;
  count?: number;
}) {
  const gt = useGT();
  const { environmentId, ruleId, name, count = 1 } = props;
  const look = useForkRuleLook(environmentId, ruleId);
  const isSmall = useMediaQuery({ max: 480 });
  const [open, setOpen] = useState(false);
  const [messageId, setMessageId] = useState(props.messageId);
  const trigger = useRef<HTMLButtonElement>(null);
  if (look === "plain") return <span>{name}</span>;
  const place = { environmentId, ruleId, messageId };
  const stopped = look === "stopped";
  const show = (next: boolean) => {
    setOpen(next);
    if (next && !props.messageId)
      setMessageId(
        trigger.current?.closest<HTMLElement>("[data-message-id]")?.dataset.messageId ?? undefined,
      );
  };
  const label = stopped
    ? gt`Rule, ${{ name }}, stopped`
    : count > 1
      ? gt`Rule, ${{ name }}, used ${{ count }} times`
      : gt`Rule, ${{ name }}`;
  const button = (
    <button
      ref={trigger}
      onClick={isSmall ? () => show(true) : undefined}
      type="button"
      aria-label={label}
      data-rule={ruleId}
      // The name as the agent wrote it, when the line is copied.
      data-markdown-copy={`[${name}](rule:${ruleId})`}
      // The press area reaches past the badge and never moves the line.
      className="group/rule relative inline-flex cursor-pointer rounded-full align-middle outline-none select-none before:absolute before:-inset-x-1 before:-inset-y-1.5 pointer-coarse:before:-inset-y-3.5"
    >
      <RuleBadge name={name} stopped={stopped} stoppedLabel={gt`Stopped`} count={count} />
    </button>
  );
  const details = <RuleDetails place={place} name={name} onClose={() => setOpen(false)} />;
  if (isSmall)
    return (
      <>
        {button}
        <Sheet open={open} onOpenChange={show}>
          <SheetPopup side="bottom" showCloseButton={false} className="max-h-[85dvh]">
            <SheetTitle className="sr-only">{name}</SheetTitle>
            {details}
          </SheetPopup>
        </Sheet>
      </>
    );
  return (
    <Popover open={open} onOpenChange={show}>
      <Tooltip disabled={open}>
        <TooltipTrigger render={<PopoverTrigger render={button} />} />
        <TooltipPopup className="max-w-72">
          <RulePreview place={place} />
        </TooltipPopup>
      </Tooltip>
      <PopoverPopup
        aria-label={name}
        align="start"
        padding="none"
        className="w-[25.5rem] max-w-[calc(100vw-1rem)]"
      >
        {details}
      </PopoverPopup>
    </Popover>
  );
}
