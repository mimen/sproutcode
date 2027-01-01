import {
  forkInboxFilterId,
  type ForkInboxPlaces,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  FORK_TASK_LENGTHS,
  type ForkTaskEntry,
  type ForkTaskFilters,
  type ForkTaskLength,
  forkTaskPicks,
  forkTaskPlaceNames,
} from "@t3tools/client-runtime/state/fork-tasks";
import { forkTaskLengthLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  MapPinIcon,
  SearchIcon,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import { InboxFilterIcon } from "../inbox/InboxFilter";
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
import type { Bots } from "./TaskParts";

interface FilterProps {
  readonly tasks: readonly ForkTaskEntry[];
  readonly places: ForkInboxPlaces;
  readonly bots: Bots;
  readonly filters: ForkTaskFilters;
  readonly onChange: (change: Partial<ForkTaskFilters>) => void;
}

const isPick = (element: Element | null): element is HTMLButtonElement =>
  element instanceof HTMLButtonElement;

/** Arrow keys walk from the search through what it found. */
function walkPicks(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const picks = [...event.currentTarget.querySelectorAll("[data-pick]")].filter(isPick);
  const at = picks.findIndex((pick) => pick === document.activeElement);
  const next = picks[event.key === "ArrowDown" ? at + 1 : at - 1];
  if (next) next.focus();
  else if (at === 0) event.currentTarget.querySelector("input")?.focus();
  event.preventDefault();
}

function Pick(props: {
  icon: ReactNode;
  label: string;
  count: number;
  chosen: boolean;
  nested?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      data-pick
      aria-pressed={props.chosen}
      onClick={props.onPick}
      className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-sm px-2 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent"
    >
      {props.nested && (
        <span
          aria-hidden
          className="relative h-7 w-3.5 before:absolute before:inset-y-0 before:start-1/2 before:w-px before:bg-border"
        />
      )}
      {props.icon}
      <span dir="auto" className="min-w-0 truncate">
        {props.label}
      </span>
      <span className="ms-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
        {props.chosen && (
          <CheckIcon aria-hidden className="size-3.5 text-primary dark:text-info-foreground" />
        )}
        {props.count}
      </span>
    </button>
  );
}

function BotFilter({ tasks, places, bots, filters, onChange }: FilterProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const { from } = filters;
  const picks = forkTaskPicks(tasks, places, filters, typed);
  const everything = forkTaskPicks(tasks, places, filters);
  const choose = (next: ForkTaskFilters["from"]) => {
    onChange({ from: next });
    setOpen(false);
  };
  const total = everything
    .filter(({ depth }) => depth === 0)
    .reduce((sum, { count }) => sum + count, 0);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setTyped("");
      }}
    >
      <PopoverTrigger render={<Button size="sm" variant={from ? "outline" : "ghost-muted"} />}>
        {from ? (
          <InboxFilterIcon filter={from} places={places} bots={bots} />
        ) : (
          <BotIcon className="max-sm:hidden" />
        )}
        <span dir="auto" className="max-w-40 truncate">
          {from ? places.label(from) : gt`All bots`}
        </span>
        <ChevronDownIcon className="size-3" />
      </PopoverTrigger>
      <PopoverPopup aria-label={gt`Filter by bot`} align="start" padding="none" width="sm">
        <div className="flex w-full flex-col tabular-nums" onKeyDown={walkPicks}>
          <label className="flex h-9 shrink-0 cursor-text items-center border-b ps-3 pe-1 text-sm">
            <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <Input
              autoFocus
              unstyled
              size="sm"
              className="min-w-0 flex-1"
              aria-label={gt`Filter by`}
              placeholder={gt`Filter by...`}
              value={typed}
              onChange={(event) => setTyped(event.currentTarget.value)}
            />
          </label>
          <div className="max-h-80 overflow-y-auto overscroll-y-contain p-1">
            {!typed.trim() && (
              <Pick
                icon={<BotIcon aria-hidden className="size-3.5 shrink-0" />}
                label={gt`All bots`}
                count={total}
                chosen={from === null}
                onPick={() => choose(null)}
              />
            )}
            {picks.map((pick) => (
              <Pick
                key={pick.id}
                icon={
                  <InboxFilterIcon
                    filter={pick.filter}
                    places={places}
                    bots={bots}
                    className="size-3.5"
                  />
                }
                label={pick.label}
                count={pick.count}
                chosen={from !== null && forkInboxFilterId(from) === forkInboxFilterId(pick.filter)}
                nested={pick.depth > 0}
                onPick={() => choose(pick.filter)}
              />
            ))}
            {typed.trim() && picks.length === 0 && (
              <p role="status" className="px-2 py-1.5 text-sm text-muted-foreground">
                {gt`No matches`}
              </p>
            )}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function ChoiceFilter<T extends string>(props: {
  icon: ReactNode;
  value: T;
  /** What it starts at, which is no filter. */
  none: T;
  choices: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const chosen = props.choices.find(([id]) => id === props.value);
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button size="sm" variant={props.value === props.none ? "ghost-muted" : "outline"} />
        }
      >
        {props.icon}
        <span dir="auto" className="max-w-40 truncate">
          {chosen?.[1]}
        </span>
        <ChevronDownIcon className="size-3" />
      </MenuTrigger>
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

// A place is named by an agent, so its key says that it is one.
const PLACE = "at:";

/** Narrows the page by whose a task is, how long it takes and where it is. */
export function TaskFilters(props: FilterProps & { className?: string }) {
  const gt = useGT();
  const m = useMessages();
  const { tasks, filters, onChange } = props;
  const names = forkTaskPlaceNames(tasks, filters.place);
  return (
    <div className={cn("flex min-w-0 items-center gap-1", props.className)}>
      <BotFilter {...props} />
      <ChoiceFilter<ForkTaskLength>
        icon={<ClockIcon className="max-sm:hidden" />}
        value={filters.length}
        none="any"
        choices={FORK_TASK_LENGTHS.map((id) => [id, forkTaskLengthLabel(id, m)])}
        onChange={(length) => onChange({ length })}
      />
      {names.length > 0 && (
        <ChoiceFilter<string>
          icon={<MapPinIcon className="max-sm:hidden" />}
          value={filters.place === null ? "" : PLACE + filters.place}
          none=""
          choices={[["", gt`Anywhere`], ...names.map((name) => [PLACE + name, name] as const)]}
          onChange={(value) => onChange({ place: value ? value.slice(PLACE.length) : null })}
        />
      )}
    </div>
  );
}
