import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { useGT } from "gt-react";
import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";
import { ArrowUpIcon, ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { PendingUserInput } from "../../session-logic";
import { Button } from "../ui/button";
import { Group, GroupSeparator } from "../ui/group";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";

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

/** The button on a pull request's card that ships it, wherever that card is. */
export function ShipAction(props: {
  ships: PendingUserInput["questions"][number]["options"];
  lead: ForkItemLead;
  disabled: boolean;
  onShip: (label: string) => void;
}) {
  const [toShip, ...others] = props.ships;
  if (!toShip) return null;
  return (
    <>
      <ItemActionHint lead={props.lead} />
      <ItemActionButton
        lead={props.lead}
        disabled={props.disabled}
        onPress={() => props.onShip(toShip.label)}
        more={others.map(({ label, description }) => ({
          label,
          description,
          onPress: () => props.onShip(label),
        }))}
      >
        <span dir="auto" className="min-w-0 truncate">
          {recommendedOption(toShip).label}
        </span>
        <ArrowUpIcon aria-hidden />
      </ItemActionButton>
    </>
  );
}

/** The button that does what an item is for. Other ways to do the same open from the arrow on it. */
export function ItemActionButton(props: {
  lead: ForkItemLead;
  /** Beside the one that leads, so never filled. */
  isSecond?: boolean;
  disabled: boolean;
  onPress: () => void;
  more?: readonly {
    readonly label: string;
    readonly description?: string | undefined;
    readonly onPress: () => void;
  }[];
  children: ReactNode;
}) {
  const { lead, more = [] } = props;
  const gt = useGT();
  const disabled = props.disabled || lead === "off";
  const button = (
    <Button
      variant={props.isSecond ? "outline" : VARIANT[lead]}
      disabled={disabled}
      onClick={props.onPress}
    >
      {props.children}
    </Button>
  );
  if (more.length === 0) return button;
  return (
    <Menu>
      <Group>
        {button}
        <GroupSeparator />
        <MenuTrigger
          render={
            <Button
              size="icon"
              variant={VARIANT[lead]}
              disabled={disabled}
              aria-label={gt`Other ways`}
            />
          }
        >
          <ChevronDownIcon />
        </MenuTrigger>
      </Group>
      <MenuPopup align="end">
        {more.map(({ label, description, onPress }) => (
          <MenuItem key={label} onClick={onPress}>
            <span className="flex max-w-72 flex-col">
              <span dir="auto">{label}</span>
              {description && description !== label && (
                <span dir="auto" className="text-xs text-muted-foreground">
                  {description}
                </span>
              )}
            </span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}
