import { LegendList, type LegendListRef } from "@legendapp/list/react";
import {
  type ForkInboxFilter,
  forkInboxFilterId,
  type ForkInboxPick,
  forkInboxPicks,
  type ForkInboxPlaces,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  ChevronRightIcon,
  FolderTreeIcon,
  MessageSquareIcon,
  MonitorIcon,
  SearchIcon,
  ZapIcon,
} from "lucide-react";
import { type KeyboardEvent, useId, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { useForkInputColor } from "../chat/forkInputColor";
import { ProjectFavicon } from "../ProjectFavicon";
import { Input } from "../ui/input";
import { InboxSourceIcon } from "./InboxSource";

type Bots = ReturnType<typeof useInboxBots>;
type Row =
  | { readonly id: string; readonly heading: string; readonly first: boolean }
  | { readonly id: string; readonly pick: ForkInboxPick };

const ITEM_HEIGHT = 28;
const HEADING_HEIGHT = 32;
const LIST_PADDING = 4;
const MAX_HEIGHT = 320;
const EVERYTHING: Pick<ReadonlySet<string>, "has"> = { has: () => true };

export function InboxFilterIcon(props: {
  filter: ForkInboxFilter;
  places: ForkInboxPlaces;
  bots: Bots;
  className?: string;
}) {
  const { level, key } = props.filter;
  const className = cn("size-4 shrink-0", props.className);
  switch (level) {
    case "kind":
      return key === "bot" ? (
        <BotIcon aria-hidden className={className} />
      ) : (
        <MessageSquareIcon aria-hidden className={className} />
      );
    case "quick":
      return <ZapIcon aria-hidden className={cn(className, "fill-current")} />;
    case "department":
      return <FolderTreeIcon aria-hidden className={className} />;
    case "machine":
      return <MonitorIcon aria-hidden className={className} />;
    case "bot":
    case "thread":
      return <InboxSourceIcon source={key} bots={props.bots} className={className} />;
    case "project": {
      const project = props.places.project(key);
      return project && <ProjectFavicon project={project} className={className} />;
    }
  }
}

function PickLabel({ label, search }: { label: string; search: string }) {
  const tone = useForkInputColor();
  const at = search ? label.toLowerCase().indexOf(search) : -1;
  return (
    <span dir="auto" className="truncate">
      {at < 0 ? (
        label
      ) : (
        <>
          {label.slice(0, at)}
          <span className={cn("font-medium", tone)}>{label.slice(at, at + search.length)}</span>
          {label.slice(at + search.length)}
        </>
      )}
    </span>
  );
}

/** The tree down to one entry, for the picker to open on it. */
function pathTo(
  filter: ForkInboxFilter | null,
  open: readonly ForkInboxEntry[],
  places: ForkInboxPlaces,
  filters: readonly ForkInboxFilter[],
) {
  if (!filter) return { row: null, expanded: new Set<string>() };
  const id = forkInboxFilterId(filter);
  for (const { id: section, picks } of forkInboxPicks(open, places, {
    filters,
    search: "",
    expanded: EVERYTHING,
  })) {
    const pick = picks.find((other) => forkInboxFilterId(other.filter) === id);
    if (pick)
      return {
        row: `${section}\n${pick.id}`,
        expanded: new Set(
          picks.flatMap((other) => (pick.id.startsWith(`${other.id}\n`) ? [other.id] : [])),
        ),
      };
  }
  return { row: null, expanded: new Set<string>() };
}

/** Finds a bot, thread, project or machine among those with open requests. Several can be chosen. */
export function InboxFilterPicker(props: {
  filters: readonly ForkInboxFilter[];
  places: ForkInboxPlaces;
  bots: Bots;
  onToggle: (filter: ForkInboxFilter) => void;
  /** Every open request, before the filter. */
  open: readonly ForkInboxEntry[];
  /** The entry to open on. */
  at: ForkInboxFilter | null;
}) {
  const { filters, places, bots, onToggle } = props;
  const gt = useGT();
  const tone = useForkInputColor();
  const listId = useId();
  const list = useRef<LegendListRef | null>(null);
  const [start] = useState(() => pathTo(props.at, props.open, places, filters));
  const [typed, setTyped] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(start.expanded);
  const [current, setCurrent] = useState<string | null>(start.row);
  const search = typed.trim().toLowerCase();

  const headings = {
    kind: "",
    bots: gt`Bots`,
    projects: gt`Projects`,
    machines: gt({ context: "computers running the server" })`Machines`,
  };
  const listRows = (words: string) => {
    const rows: Row[] = [];
    for (const section of forkInboxPicks(props.open, places, {
      filters,
      search: words,
      expanded,
    })) {
      if (headings[section.id])
        rows.push({ id: section.id, heading: headings[section.id], first: rows.length === 0 });
      for (const pick of section.picks) rows.push({ id: `${section.id}\n${pick.id}`, pick });
    }
    return rows;
  };
  const whole = listRows("");
  const rows = search ? listRows(search) : whole;
  // As tall as the whole tree however few match, so nothing moves while someone types.
  const height = Math.min(
    MAX_HEIGHT,
    whole.reduce(
      (sum, row) => sum + ("pick" in row ? ITEM_HEIGHT : HEADING_HEIGHT),
      LIST_PADDING * 2,
    ),
  );
  const picks = rows.flatMap((row) => ("pick" in row ? [row] : []));
  const at = Math.max(
    0,
    picks.findIndex(({ id }) => id === current),
  );
  const active = picks[at];
  const optionId = (id: string) => `${listId}-${rows.findIndex((row) => row.id === id)}`;

  const setOpen = (pick: ForkInboxPick, open: boolean) =>
    setExpanded((before) => {
      const next = new Set(before);
      if (open) next.add(pick.id);
      else next.delete(pick.id);
      return next;
    });
  const step = (by: 1 | -1) => {
    const next = picks[(at + by + picks.length) % picks.length];
    if (!next) return;
    setCurrent(next.id);
    if (next === picks[0]) void list.current?.scrollToOffset({ offset: 0, animated: false });
    else
      void list.current?.scrollIndexIntoView({
        index: rows.indexOf(next),
        animated: false,
        viewportMargin: { start: 8, end: 8 },
      });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!active || event.nativeEvent.isComposing) return;
    const { pick } = active;
    if (event.key === "ArrowDown") step(1);
    else if (event.key === "ArrowUp") step(-1);
    else if (event.key === "Enter") onToggle(pick.filter);
    // With words in the box these two move the caret.
    else if (typed === "" && pick.open === false && event.key === "ArrowRight") setOpen(pick, true);
    else if (typed === "" && pick.open === true && event.key === "ArrowLeft") setOpen(pick, false);
    else return;
    event.preventDefault();
  };
  const [initial] = useState(() => rows.findIndex(({ id }) => id === start.row));

  return (
    <div className="flex w-full flex-col tabular-nums">
      <label className="flex h-9 shrink-0 cursor-text items-center border-b ps-3 pe-1 text-sm">
        <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <Input
          autoFocus
          unstyled
          size="sm"
          className="min-w-0 flex-1"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={active && optionId(active.id)}
          aria-label={gt`Filter by`}
          placeholder={gt`Filter by...`}
          value={typed}
          onChange={(event) => {
            setTyped(event.currentTarget.value);
            setCurrent(null);
            void list.current?.scrollToOffset({ offset: 0, animated: false });
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <div
        id={listId}
        role="listbox"
        aria-label={gt`Filter inbox`}
        aria-multiselectable
        style={{ height }}
      >
        {rows.length === 0 ? (
          <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
            {gt`No matches`}
          </p>
        ) : (
          <LegendList<Row>
            ref={list}
            data={rows}
            keyExtractor={(row) => row.id}
            getItemType={(row) => ("pick" in row ? "pick" : "heading")}
            estimatedItemSize={ITEM_HEIGHT}
            drawDistance={160}
            recycleItems={false}
            {...(initial > 0 ? { initialScrollIndex: { index: initial, viewPosition: 0.5 } } : {})}
            extraData={[active?.id, filters, bots, places]}
            style={{ paddingTop: LIST_PADDING, paddingBottom: LIST_PADDING }}
            contentContainerClassName="px-1"
            className="h-full min-h-0 overflow-x-hidden overscroll-y-contain"
            renderItem={({ item: row }) => {
              if (!("pick" in row))
                return (
                  <div
                    role="presentation"
                    className={cn(
                      "flex h-8 items-end px-2 pb-1 text-xs font-medium text-muted-foreground",
                      !row.first && "border-t",
                    )}
                  >
                    {row.heading}
                  </div>
                );
              const { pick } = row;
              const nests = !search && (row.id.startsWith("bots") || row.id.startsWith("projects"));
              return (
                <div
                  id={optionId(row.id)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={pick.chosen}
                  aria-label={pick.label}
                  // The text field keeps the focus.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => row.id !== active?.id && setCurrent(row.id)}
                  onClick={() => {
                    setCurrent(row.id);
                    onToggle(pick.filter);
                  }}
                  className={cn(
                    "flex h-7 cursor-pointer items-center gap-2 rounded-sm px-2 text-sm",
                    row.id === active?.id && "bg-accent text-accent-foreground",
                  )}
                >
                  {nests && (
                    <span className="-ms-1 flex shrink-0 items-center">
                      {Array.from({ length: pick.depth }, (_, level) => (
                        <span
                          key={level}
                          className="relative h-7 w-4 before:absolute before:inset-y-0 before:start-2 before:w-px before:bg-border"
                        />
                      ))}
                      {pick.open === null ? (
                        <span className="w-4" />
                      ) : (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-label={
                            pick.open
                              ? gt`Collapse ${{ name: pick.label }}`
                              : gt`Expand ${{ name: pick.label }}`
                          }
                          className="flex size-4 cursor-pointer items-center justify-center rounded hover:bg-foreground/10"
                          onClick={(event) => {
                            event.stopPropagation();
                            setOpen(pick, !pick.open);
                          }}
                        >
                          <ChevronRightIcon className={cn("size-3", pick.open && "rotate-90")} />
                        </button>
                      )}
                    </span>
                  )}
                  <InboxFilterIcon
                    filter={pick.filter}
                    places={places}
                    bots={bots}
                    className="size-3.5"
                  />
                  <PickLabel label={pick.label} search={search} />
                  {search && pick.parent && (
                    <span dir="auto" className="min-w-0 truncate text-xs text-muted-foreground">
                      {places.label(pick.parent)}
                    </span>
                  )}
                  <span className="ms-auto flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    {pick.chosen && <CheckIcon aria-hidden className={cn("size-3.5", tone)} />}
                    {pick.count}
                  </span>
                </div>
              );
            }}
          />
        )}
      </div>
    </div>
  );
}
