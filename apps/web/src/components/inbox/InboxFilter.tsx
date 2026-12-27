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
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BotIcon,
  CheckIcon,
  ChevronRightIcon,
  FolderTreeIcon,
  ListFilterIcon,
  MessageSquareIcon,
  MonitorIcon,
  XIcon,
} from "lucide-react";
import { type KeyboardEvent, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { useForkInputColor } from "../chat/forkInputColor";
import { ProjectFavicon } from "../ProjectFavicon";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Command,
  CommandDialog,
  CommandDialogPopup,
  CommandDialogTrigger,
  CommandFooter,
  CommandInput,
  CommandItem,
  CommandListHeading,
  CommandListVirtualized,
} from "../ui/command";
import { Kbd, KbdGroup } from "../ui/kbd";
import { InboxSourceIcon } from "./InboxSource";

type Bots = ReturnType<typeof useInboxBots>;
interface Shown {
  readonly filters: readonly ForkInboxFilter[];
  readonly places: ForkInboxPlaces;
  readonly bots: Bots;
  readonly onToggle: (filter: ForkInboxFilter) => void;
}
type Row =
  | { readonly id: string; readonly heading: string; readonly first: boolean }
  | { readonly id: string; readonly pick: ForkInboxPick; readonly index: number };

const ITEM_HEIGHT = 32;
const HEADING_HEIGHT = 34;
const LIST_PADDING = 8;

function FilterIcon(props: {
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

/** What the Inbox is narrowed to. Each one is a way out of itself. */
export function InboxFilterChips({ filters, places, bots, onToggle }: Shown) {
  const gt = useGT();
  return filters.map((filter) => {
    const label = places.label(filter);
    return (
      <Badge
        key={forkInboxFilterId(filter)}
        size="control"
        variant="outline"
        render={
          <button
            type="button"
            aria-label={gt`Remove filter ${{ name: label }}`}
            onClick={() => onToggle(filter)}
          />
        }
      >
        <FilterIcon filter={filter} places={places} bots={bots} className="size-3.5" />
        <span dir="auto" className="max-w-40 truncate">
          {label}
        </span>
        <XIcon aria-hidden />
      </Badge>
    );
  });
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

/** Finds a bot, thread, project or machine among those with open requests. */
export function InboxFilter(
  props: Shown & {
    /** Every open request, before the filter. */
    open: readonly ForkInboxEntry[];
    /** How many the filter leaves. */
    count: number;
  },
) {
  const gt = useGT();
  const [shown, setShown] = useState(false);
  return (
    <CommandDialog open={shown} onOpenChange={setShown}>
      <CommandDialogTrigger
        render={
          <Button
            size="sm"
            variant="ghost-muted"
            aria-label={gt({ context: "verb, narrow the inbox" })`Filter`}
            disabled={props.open.length === 0 && props.filters.length === 0}
          />
        }
      >
        <ListFilterIcon />
        <span className="hidden @2xl/bar:inline">
          {gt({ context: "verb, narrow the inbox" })`Filter`}
        </span>
        {/* The chips have no room there. */}
        {props.filters.length > 0 && (
          <span className="tabular-nums sm:hidden">{props.filters.length}</span>
        )}
      </CommandDialogTrigger>
      <CommandDialogPopup aria-label={gt`Filter inbox`} className="max-h-[70vh] overflow-hidden">
        <Picker {...props} onDone={() => setShown(false)} />
      </CommandDialogPopup>
    </CommandDialog>
  );
}

function Picker(props: Parameters<typeof InboxFilter>[0] & { onDone: () => void }) {
  const { filters, places, bots, onToggle } = props;
  const gt = useGT();
  const tone = useForkInputColor();
  const list = useRef<LegendListRef | null>(null);
  const [typed, setTyped] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const search = typed.trim().toLowerCase();

  const headings = {
    kind: "",
    bots: gt`Bots`,
    projects: gt`Projects`,
    machines: gt({ context: "computers running the server" })`Machines`,
  };
  const rows: Row[] = [];
  const picks: ForkInboxPick[] = [];
  let height = LIST_PADDING * 2;
  for (const section of forkInboxPicks(props.open, places, { filters, search, expanded })) {
    if (headings[section.id]) {
      rows.push({ id: section.id, heading: headings[section.id], first: rows.length === 0 });
      height += HEADING_HEIGHT;
    }
    for (const pick of section.picks) {
      rows.push({ id: `${section.id}\n${pick.id}`, pick, index: picks.length });
      picks.push(pick);
      height += ITEM_HEIGHT;
    }
  }
  const valueOf = new Map(
    rows.flatMap((row) => ("pick" in row ? [[row.pick, row.id] as const] : [])),
  );
  const values = picks.map((pick) => valueOf.get(pick)!);
  const active = picks[Math.max(0, highlighted === null ? 0 : values.indexOf(highlighted))];

  const setOpen = (pick: ForkInboxPick, open: boolean) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (open) next.add(pick.id);
      else next.delete(pick.id);
      return next;
    });
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!active || event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      // The highlighted row may be scrolled out of the rows that are drawn.
      event.preventDefault();
      (event as typeof event & { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.();
      onToggle(active.filter);
      return;
    }
    // With words in the box the arrows move the caret.
    if (typed !== "" || active.open === null) return;
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    setOpen(active, event.key === "ArrowRight");
  };

  return (
    <Command
      mode="none"
      virtualized
      items={values}
      value={typed}
      onValueChange={(next, details) => {
        if (details.reason !== "item-press") setTyped(next);
      }}
      onItemHighlighted={(value, details) => {
        setHighlighted(typeof value === "string" ? value : null);
        if (details.reason !== "keyboard") return;
        const index = rows.findIndex((row) => row.id === value);
        if (details.index === 0) void list.current?.scrollToOffset({ offset: 0, animated: false });
        else if (index >= 0)
          void list.current?.scrollIndexIntoView({
            index,
            animated: false,
            viewportMargin: { start: 24, end: 24 },
          });
      }}
    >
      <CommandInput
        aria-label={gt`Filter by`}
        placeholder={gt`Filter by...`}
        onKeyDown={onKeyDown}
      />
      {filters.length > 0 && (
        <div className="flex max-h-20 shrink-0 flex-wrap items-center gap-1.5 overflow-y-auto px-4 pb-3">
          <InboxFilterChips {...{ filters, places, bots, onToggle }} />
        </div>
      )}
      <div className="min-h-0 shrink border-t tabular-nums" style={{ height }}>
        {rows.length === 0 ? null : (
          <CommandListVirtualized aria-multiselectable>
            <LegendList<Row>
              ref={list}
              data={rows}
              keyExtractor={(row) => row.id}
              getItemType={(row) => ("pick" in row ? "pick" : "heading")}
              estimatedItemSize={ITEM_HEIGHT}
              drawDistance={160}
              recycleItems={false}
              extraData={props}
              style={{ paddingTop: LIST_PADDING, paddingBottom: LIST_PADDING }}
              contentContainerClassName="px-2"
              className="h-full min-h-0 overflow-x-hidden overscroll-y-contain"
              renderItem={({ item: row }) => {
                if (!("pick" in row))
                  return (
                    <div className={cn("h-8.5 pt-1", !row.first && "border-t")}>
                      <CommandListHeading>{row.heading}</CommandListHeading>
                    </div>
                  );
                const { pick } = row;
                return (
                  <CommandItem
                    index={row.index}
                    value={row.id}
                    aria-checked={pick.chosen}
                    aria-label={pick.label}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onToggle(pick.filter)}
                  >
                    {!search && !row.id.startsWith("kind") && !row.id.startsWith("machines") && (
                      <span className="flex shrink-0 items-center">
                        {Array.from({ length: pick.depth }, (_, level) => (
                          <span
                            key={level}
                            className="relative h-5 w-6 before:absolute before:-inset-y-1.5 before:start-2.5 before:w-px before:bg-border"
                          />
                        ))}
                        {pick.open === null ? (
                          <span className="w-5" />
                        ) : (
                          <button
                            type="button"
                            tabIndex={-1}
                            aria-label={
                              pick.open
                                ? gt`Collapse ${{ name: pick.label }}`
                                : gt`Expand ${{ name: pick.label }}`
                            }
                            className="flex size-5 cursor-pointer items-center justify-center rounded hover:bg-foreground/10"
                            onClick={(event) => {
                              event.stopPropagation();
                              setOpen(pick, !pick.open);
                            }}
                          >
                            <ChevronRightIcon
                              className={cn("size-3.5", pick.open && "rotate-90")}
                            />
                          </button>
                        )}
                      </span>
                    )}
                    <FilterIcon filter={pick.filter} places={places} bots={bots} />
                    <PickLabel label={pick.label} search={search} />
                    {search && pick.parent && (
                      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                        {pick.parent.level !== "department" && (
                          <FilterIcon
                            filter={pick.parent}
                            places={places}
                            bots={bots}
                            className="size-3"
                          />
                        )}
                        <span dir="auto" className="truncate">
                          {places.label(pick.parent)}
                        </span>
                      </span>
                    )}
                    <span className="ms-auto flex shrink-0 items-center gap-2.5 text-xs text-muted-foreground">
                      {pick.chosen && <CheckIcon aria-hidden className={cn("size-4", tone)} />}
                      {pick.count}
                    </span>
                  </CommandItem>
                );
              }}
            />
          </CommandListVirtualized>
        )}
      </div>
      {rows.length === 0 && (
        <p role="status" className="px-4 pb-4 text-center text-sm text-muted-foreground">
          {gt`No matches`}
        </p>
      )}
      <CommandFooter>
        <div className="flex items-center gap-3 text-xs max-sm:invisible">
          <KbdGroup>
            <Kbd>
              <ArrowUpIcon />
            </Kbd>
            <Kbd>
              <ArrowDownIcon />
            </Kbd>
            {gt`Navigate`}
          </KbdGroup>
          {!search && (
            <KbdGroup>
              <Kbd>
                <ArrowLeftIcon />
              </Kbd>
              <Kbd>
                <ArrowRightIcon />
              </Kbd>
              {gt({ context: "verb, open and close a branch of a tree" })`Browse`}
            </KbdGroup>
          )}
          <KbdGroup>
            <Kbd>Enter</Kbd>
            {gt({ context: "verb" })`Select`}
          </KbdGroup>
        </div>
        <div className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
          <span role="status">
            {props.count === 1 ? gt`1 request` : gt`${{ count: props.count }} requests`}
          </span>
          <Button size="xs" variant="outline" onClick={props.onDone}>
            {gt({ context: "close, finished choosing" })`Done`}
          </Button>
        </div>
      </CommandFooter>
    </Command>
  );
}
