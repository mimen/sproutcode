import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "../ui/button";

const VARIANT = { filled: "default", quiet: "outline", off: "default" } as const;

/** Why the action is off. It is written out, since a button that is off shows no tooltip. */
export function ItemActionHint({ lead }: { lead: ForkItemLead }) {
  const gt = useGT();
  return lead === "off" ? (
    <span
      role="status"
      className="me-1.5 min-w-0 text-end text-xs text-balance text-muted-foreground"
    >
      {gt`Send or clear your message first`}
    </span>
  ) : null;
}

/** The button that does what an item is for, beside its answers or in place of them. */
export function ItemActionButton(props: {
  lead: ForkItemLead;
  /** Beside the one that leads, so never filled. */
  isSecond?: boolean;
  disabled: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant={props.isSecond ? "outline" : VARIANT[props.lead]}
      disabled={props.disabled || props.lead === "off"}
      onClick={props.onPress}
    >
      {props.children}
    </Button>
  );
}
