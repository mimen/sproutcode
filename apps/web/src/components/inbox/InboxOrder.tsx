import type {
  ForkInboxGroupBy,
  ForkInboxSort,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import { useGT } from "gt-react";
import { ArrowDownWideNarrowIcon, ChevronDownIcon, LayersIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "../ui/button";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../ui/menu";

/** Its choice shows only when it is not the usual one, and where the bar has room for it. */
function OrderMenu<T extends string>(props: {
  name: string;
  icon: ReactNode;
  choices: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { choices, value } = props;
  const label = choices.find(([id]) => id === value)![1];
  const usual = value === choices[0]![0];
  return (
    <Menu>
      <MenuTrigger
        title={`${props.name}: ${label}`}
        render={
          <Button
            size="sm"
            variant={usual ? "ghost-muted" : "ghost"}
            aria-label={`${props.name}: ${label}`}
          />
        }
      >
        {props.icon}
        <span className="hidden @2xl/bar:inline">{props.name}</span>
        {!usual && <span className="hidden text-muted-foreground @3xl/bar:inline">{label}</span>}
        <ChevronDownIcon className="hidden size-3 opacity-70 @md/bar:inline" />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup value={value} onValueChange={(next) => props.onChange(next as T)}>
          {choices.map(([id, text]) => (
            <MenuRadioItem key={id} value={id} closeOnClick>
              <span className="flex items-center justify-between gap-3">
                {text}
                <MenuRadioItemIndicator />
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

/** How the list is arranged. */
export function InboxOrder(props: {
  grouping: ForkInboxGroupBy;
  onGrouping: (grouping: ForkInboxGroupBy) => void;
  sort: ForkInboxSort;
  onSort: (sort: ForkInboxSort) => void;
}) {
  const gt = useGT();
  return (
    <>
      <OrderMenu
        name={gt({ context: "verb, arrange the list under headings" })`Group`}
        icon={<LayersIcon />}
        choices={[
          ["priority", gt`Due date`],
          ["kind", gt`Kind`],
          ["bot", gt`Bot or thread`],
          ["project", gt`Project`],
          ["none", gt({ context: "no grouping" })`None`],
        ]}
        value={props.grouping}
        onChange={props.onGrouping}
      />
      <OrderMenu
        name={gt({ context: "verb, order the list" })`Sort`}
        icon={<ArrowDownWideNarrowIcon />}
        choices={[
          ["due", gt`Due date`],
          ["newest", gt`Newest`],
          ["oldest", gt`Oldest`],
        ]}
        value={props.sort}
        onChange={props.onSort}
      />
    </>
  );
}
