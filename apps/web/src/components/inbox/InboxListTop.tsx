import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxFilter,
  forkInboxFilterId,
  type ForkInboxGroupBy,
  type ForkInboxPlaces,
  type ForkInboxSort,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  type ForkInboxPlace,
  forkInboxPlaceLabels,
  isForkInboxMixed,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT, useMessages } from "gt-react";
import {
  ArrowDownWideNarrowIcon,
  Columns3Icon,
  ListFilterIcon,
  LayoutListIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";

import { isElectron } from "../../env";
import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { InboxFilterIcon, InboxFilterPicker } from "./InboxFilter";
import { InboxPlaceIcon } from "./InboxPlaceIcon";
import { inboxCommandOf, inboxShortcut } from "./inboxShortcuts";

export type InboxView = "list" | "columns";
type Choices<T extends string> = readonly (readonly [T, string])[];

function ChoiceMenu<T extends string>(props: {
  trigger: ReactElement;
  children: ReactNode;
  choices: Choices<T>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <Menu>
      <MenuTrigger render={props.trigger}>{props.children}</MenuTrigger>
      <MenuPopup align="start">
        <MenuRadioGroup value={props.value} onValueChange={(next) => props.onChange(next as T)}>
          {props.choices.map(([id, text]) => (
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

const CHIP_NAME =
  "flex h-full min-w-0 cursor-pointer items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Its name opens the menu it came from. Its cross takes it away. */
function Chip(props: {
  children: ReactNode;
  /** Names what the cross removes. */
  label: string;
  /** Group and Sort arrange the list, so they are filled. A filter narrows it and is outlined. */
  arranges?: boolean;
  onRemove: () => void;
}) {
  const gt = useGT();
  return (
    <li
      className={cn(
        "flex h-6 max-w-full items-center gap-1 rounded-md ps-1.75 pe-0.5 text-xs font-medium",
        props.arranges ? "bg-foreground/[0.07]" : "border",
      )}
    >
      {props.children}
      <button
        type="button"
        aria-label={gt`Remove ${{ name: props.label }}`}
        onClick={props.onRemove}
        className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <XIcon aria-hidden className="size-3" />
      </button>
    </li>
  );
}

/**
 * What can be done to the list, on a line that says nothing of what is set and so never moves. What
 * is set follows on a line of its own, which is there only then.
 */
export function InboxListTop(props: {
  /** The list has the page to itself, with the window's own buttons beside it. */
  alone: boolean;
  /** What closed lately is in its own order. */
  history: boolean;
  bots: ReturnType<typeof useInboxBots>;
  places: ForkInboxPlaces;
  place: ForkInboxPlace;
  /** What the place holds, before the filter. */
  total: number;
  /** Every open request, before the filter. */
  open: readonly ForkInboxEntry[];
  filters: readonly ForkInboxFilter[];
  onToggle: (filter: ForkInboxFilter) => void;
  onClear: () => void;
  grouping: ForkInboxGroupBy;
  onGrouping: (grouping: ForkInboxGroupBy) => void;
  /** Messages can also stand side by side, and be grouped by whose turn it is. */
  messages: boolean;
  /** Null where there is no room for columns. */
  view: InboxView | null;
  onView: (view: InboxView) => void;
  sort: ForkInboxSort;
  onSort: (sort: ForkInboxSort) => void;
  search: string;
  onSearch: (search: string) => void;
}) {
  const { filters, grouping, sort, history, places, bots, place } = props;
  const gt = useGT();
  const placeName = forkInboxPlaceLabels(useMessages())[place];
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const button = useRef<HTMLButtonElement>(null);
  /** The chip the picker opened from. It can go while the picker is open. */
  const chip = useRef<HTMLElement | null>(null);
  const [picking, setPicking] = useState(false);
  const [at, setAt] = useState<ForkInboxFilter | null>(null);
  const from = () => (chip.current?.isConnected ? chip.current : button.current);
  const pick = (filter: ForkInboxFilter | null, anchor: HTMLElement | null) => {
    chip.current = anchor;
    setAt(filter);
    setPicking(true);
  };
  const filterable = props.open.length > 0 || filters.length > 0;
  const onKeyDown = useStableCallback((event: globalThis.KeyboardEvent) => {
    if (!filterable || inboxCommandOf(event, keybindings, { updateOpen: false }) !== "inbox.filter")
      return;
    event.preventDefault();
    pick(null, null);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener for as long as the list is on screen
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);
  const [searching, setSearching] = useState(props.search !== "");
  const columns = props.view === "columns";
  const forMessages: Choices<ForkInboxGroupBy> = [
    ["turn", gt`Whose turn it is`],
    ["topic", gt`What it's about`],
  ];
  const groupings: Choices<ForkInboxGroupBy> = columns
    ? forMessages
    : [
        ["priority", gt`Due date`],
        ["kind", gt`Kind`],
        ["bot", gt`Bot or thread`],
        ["project", gt`Project`],
        ...(props.messages ? forMessages : []),
        ["none", gt`No groups`],
      ];
  /** What the chip's cross goes back to. */
  const resting: ForkInboxGroupBy = columns ? "turn" : "priority";
  const views: Choices<InboxView> = [
    ["list", gt`List`],
    ["columns", gt`Columns`],
  ];
  const sorts: Choices<ForkInboxSort> = [
    ["due", gt`Due date`],
    ["newest", gt`Newest`],
    ["oldest", gt`Oldest`],
  ];
  const names = {
    filter: gt({ context: "verb, narrow the inbox" })`Filter`,
    group: gt({ context: "verb, arrange the list under headings" })`Group`,
    sort: gt({ context: "verb, order the list" })`Sort`,
    view: gt({ context: "how the list is laid out" })`View`,
  };
  const grouped = !history && grouping !== resting;
  const sorted = !history && sort !== "due";
  const set = filters.length + Number(grouped) + Number(sorted);
  const closeSearch = () => {
    props.onSearch("");
    setSearching(false);
  };
  const shortcut = inboxShortcut(keybindings, "inbox.filter");
  const word = searching ? "sr-only" : "sr-only @3xs/list:not-sr-only";
  return (
    <>
      <WorkspacePageHeader
        electron={isElectron}
        reserveNativeControls={isElectron && props.alone}
        className="@container/list gap-0.5"
      >
        {place === "inbox" && <h1 className="sr-only">{placeName}</h1>}
        <span className="-ms-2.5 flex shrink-0">
          <Popover
            open={picking}
            onOpenChange={(next) => (next ? pick(null, null) : setPicking(false))}
          >
            <PopoverTrigger
              ref={button}
              render={
                <Button
                  size="sm"
                  variant="ghost-muted"
                  title={shortcut ? `${names.filter} (${shortcut})` : names.filter}
                  disabled={!filterable}
                />
              }
            >
              <ListFilterIcon />
              <span className={word}>{names.filter}</span>
            </PopoverTrigger>
            <PopoverPopup
              aria-label={gt`Filter inbox`}
              align="start"
              anchor={from}
              padding="none"
              width="md"
              finalFocus={() => from() ?? true}
            >
              <InboxFilterPicker
                {...{ filters, places, bots, at }}
                onToggle={props.onToggle}
                open={props.open}
              />
            </PopoverPopup>
          </Popover>
        </span>
        <ChoiceMenu
          trigger={
            <Button size="sm" variant="ghost-muted" title={names.group} disabled={history} />
          }
          choices={groupings}
          value={grouping}
          onChange={props.onGrouping}
        >
          <LayoutListIcon />
          <span className={word}>{names.group}</span>
        </ChoiceMenu>
        <ChoiceMenu
          trigger={<Button size="sm" variant="ghost-muted" title={names.sort} disabled={history} />}
          choices={sorts}
          value={sort}
          onChange={props.onSort}
        >
          <ArrowDownWideNarrowIcon />
          <span className={word}>{names.sort}</span>
        </ChoiceMenu>
        {props.view && !history && (
          <ChoiceMenu
            trigger={<Button size="sm" variant="ghost-muted" title={names.view} />}
            choices={views}
            value={props.view}
            onChange={props.onView}
          >
            <Columns3Icon />
            <span className={word}>{names.view}</span>
          </ChoiceMenu>
        )}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
          {searching && (
            <Input
              autoFocus
              size="sm"
              type="search"
              aria-label={gt`Search the Inbox`}
              placeholder={gt`Search the Inbox`}
              value={props.search}
              onChange={(event) => props.onSearch(event.currentTarget.value)}
              onKeyDown={(event) => event.key === "Escape" && closeSearch()}
            />
          )}
          <span className="-me-1.5 flex shrink-0">
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={searching ? gt`Close search` : gt`Search the Inbox`}
              onClick={() => (searching ? closeSearch() : setSearching(true))}
            >
              {searching ? <XIcon /> : <SearchIcon />}
            </Button>
          </span>
        </div>
      </WorkspacePageHeader>
      {place !== "inbox" && !history && (
        <h1 className="flex shrink-0 items-center gap-2 px-4.5 pt-0.5 pb-2 text-sm font-medium">
          <InboxPlaceIcon colored={!isForkInboxMixed(place)} place={place} className="size-4" />
          <span className="truncate">{placeName}</span>
          <span className="font-normal text-muted-foreground tabular-nums">{props.total}</span>
        </h1>
      )}
      {set > 0 && (
        <ul
          aria-label={gt`Set on this list`}
          className="flex max-h-28 shrink-0 flex-wrap gap-1.5 overflow-y-auto px-3 pt-0.5 pb-2"
        >
          {filters.map((filter) => {
            const label = places.label(filter);
            return (
              <Chip
                key={forkInboxFilterId(filter)}
                label={label}
                onRemove={() => props.onToggle(filter)}
              >
                <button
                  type="button"
                  className={CHIP_NAME}
                  onClick={(event) => pick(filter, event.currentTarget)}
                >
                  <InboxFilterIcon {...{ filter, places, bots }} className="size-3" />
                  <span dir="auto" className="max-w-48 truncate">
                    {label}
                  </span>
                </button>
              </Chip>
            );
          })}
          {grouped && (
            <Chip arranges label={names.group} onRemove={() => props.onGrouping(resting)}>
              <ChoiceMenu
                trigger={<button type="button" className={CHIP_NAME} />}
                choices={groupings}
                value={grouping}
                onChange={props.onGrouping}
              >
                <LayoutListIcon aria-hidden className="size-3" />
                {groupings.find(([id]) => id === grouping)![1]}
              </ChoiceMenu>
            </Chip>
          )}
          {sorted && (
            <Chip arranges label={names.sort} onRemove={() => props.onSort("due")}>
              <ChoiceMenu
                trigger={<button type="button" className={CHIP_NAME} />}
                choices={sorts}
                value={sort}
                onChange={props.onSort}
              >
                <ArrowDownWideNarrowIcon aria-hidden className="size-3" />
                {sorts.find(([id]) => id === sort)![1]}
              </ChoiceMenu>
            </Chip>
          )}
          {set > 2 && (
            <li className="flex">
              <Button size="xs" variant="ghost-muted" onClick={props.onClear}>
                {gt`Clear all`}
              </Button>
            </li>
          )}
        </ul>
      )}
    </>
  );
}
