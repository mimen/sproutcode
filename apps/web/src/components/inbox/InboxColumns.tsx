import {
  type ForkInboxEntry,
  forkInboxBotKey,
  forkInboxEntryId,
  type ForkInboxGroup,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxLastWrote,
  forkInboxMessageColumns,
  forkInboxMessageGroupLabel,
  type ForkInboxMessageGrouping,
} from "@t3tools/client-runtime/state/fork-inbox-messages";
import { useGT, useLocale, useMessages } from "gt-react";
import { CornerDownLeftIcon, CornerUpRightIcon, PlusIcon } from "lucide-react";
import { type MouseEvent, use, useState } from "react";

import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { InboxKindIcon } from "./InboxFacts";
import { InboxEntryState, InboxOneKind, walkInboxLines } from "./InboxList";
import { InboxSource } from "./InboxSource";

function WroteIcon({ by }: { by: "me" | "them" | "nobody" }) {
  const className = "size-3 shrink-0";
  if (by === "nobody") return <PlusIcon aria-hidden className={className} />;
  return by === "me" ? (
    <CornerUpRightIcon aria-hidden className={className} />
  ) : (
    <CornerDownLeftIcon aria-hidden className={className} />
  );
}
/** A color for each person, the same on every card of theirs. */
const TINTS = [
  "bg-rose-500/12 text-rose-700 dark:text-rose-300",
  "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  "bg-sky-500/12 text-sky-700 dark:text-sky-300",
  "bg-violet-500/12 text-violet-700 dark:text-violet-300",
];

function Person({ name }: { name: string }) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const initials = `${[...(words[0] ?? "")][0] ?? ""}${words.length > 1 ? [...words[1]!][0] : ""}`;
  const tint = [...name].reduce((sum, letter) => sum + letter.codePointAt(0)!, 0) % TINTS.length;
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-full text-3xs font-medium uppercase",
        TINTS[tint],
      )}
    >
      {initials}
    </span>
  );
}

/** One message to send: who it goes to, what it is about, who wrote last. Never its text. */
function MessageCard(props: {
  entry: ForkInboxEntry;
  bots: ReturnType<typeof useInboxBots>;
  nowMs: number;
  onSelect: (entry: ForkInboxEntry) => void;
  onContextMenu: (entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { entry, nowMs } = props;
  const oneKind = use(InboxOneKind);
  const m = useMessages();
  const locale = useLocale();
  const wrote = forkInboxLastWrote(entry, { nowMs, locale, m });
  // A question names nobody, so what it asks stands on top.
  const line = entry.person ? (entry.gist ?? entry.title) : entry.gist;
  return (
    <button
      type="button"
      data-inbox-line
      onClick={() => props.onSelect(entry)}
      onContextMenu={(event) => props.onContextMenu(entry, event)}
      className="flex w-full flex-col gap-1 border-b px-3 py-2.5 text-start text-sm outline-none last:border-b-0 hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40"
    >
      <span className="flex w-full items-start gap-2">
        {entry.person && <Person name={entry.person} />}
        <span
          dir="auto"
          className={cn(
            "min-w-0 flex-1 font-medium",
            entry.person ? "truncate" : "line-clamp-2 wrap-anywhere",
          )}
        >
          {entry.person ?? entry.title}
        </span>
        {!oneKind && (
          <span className="flex h-5 shrink-0 items-center">
            <InboxKindIcon of={entry} className="size-3.5" />
          </span>
        )}
      </span>
      {line && (
        <span dir="auto" className="line-clamp-2 wrap-anywhere">
          {line}
        </span>
      )}
      <span className="flex min-h-4 w-full items-center gap-2 text-xs text-muted-foreground">
        {wrote ? (
          <span className="flex min-w-0 flex-1 items-center gap-1">
            <WroteIcon by={wrote.by} />
            <span className="truncate">{wrote.text}</span>
          </span>
        ) : (
          <span className="min-w-0 flex-1">
            <InboxSource source={forkInboxBotKey(entry)} bots={props.bots} />
          </span>
        )}
        <InboxEntryState entry={entry} nowMs={nowMs} />
      </span>
    </button>
  );
}

const MIN_WIDTH = 256;
const GAP = 16;
const EDGE = 18;
/** More than a column shows at once. */
const isLong = (group: ForkInboxGroup<ForkInboxEntry>, long: string | null) =>
  group.key === long && group.entries.length > 8;

/** Messages side by side, a column for each group. */
export function InboxColumns(props: {
  groups: readonly ForkInboxGroup<ForkInboxEntry>[];
  by: ForkInboxMessageGrouping;
  bots: ReturnType<typeof useInboxBots>;
  nowMs: number;
  onSelect: (entry: ForkInboxEntry) => void;
  onContextMenu: (entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const { groups, by } = props;
  const [width, setWidth] = useState(0);
  const columns = forkInboxMessageColumns(groups, by);
  const fits = Math.floor((width + GAP) / (MIN_WIDTH + GAP));
  // Those who wait are the most, so they get the room that is left.
  const long = by === "turn" && fits > columns.length ? "waiting" : null;
  if (groups.length === 0)
    return (
      <p role="status" className="flex-1 px-4.5 pt-3 text-sm text-muted-foreground">
        {gt`No requests match`}
      </p>
    );
  return (
    <div
      data-testid="inbox-columns"
      ref={(host) => {
        if (!host) return;
        const measure = () => setWidth(host.clientWidth - 2 * EDGE);
        measure();
        return observeResize(host, measure);
      }}
      className="flex min-h-0 flex-1 gap-4 overflow-x-auto px-4.5 pt-2 pb-4"
      onKeyDown={walkInboxLines}
    >
      {columns.map((column) => (
        <div
          key={column[0]!.key}
          className={cn(
            "flex min-h-0 min-w-64 flex-col gap-2 overflow-y-auto",
            isLong(column[0]!, long) ? "max-w-196 flex-[2]" : "max-w-96 flex-1",
          )}
        >
          {column.map((group) => {
            const { key, entries } = group;
            const label = forkInboxMessageGroupLabel(key, by, m);
            // Side by side, so the longest waits are on top of both.
            const stacks = isLong(group, long)
              ? [0, 1].map((side) => entries.filter((_, index) => index % 2 === side))
              : [entries];
            return (
              <section key={key} aria-label={label}>
                <h2 className="sticky top-0 z-1 flex h-8 items-center gap-2 bg-background px-1 text-sm font-medium">
                  <span dir="auto" className="min-w-0 flex-1 truncate">
                    {label}
                  </span>
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {entries.length}
                  </span>
                </h2>
                <div className="flex items-start gap-4">
                  {stacks.map((stack) => (
                    <div
                      key={forkInboxEntryId(stack[0]!)}
                      className="min-w-0 flex-1 overflow-hidden rounded-xl border bg-card"
                    >
                      {stack.map((entry) => (
                        <MessageCard key={forkInboxEntryId(entry)} entry={entry} {...props} />
                      ))}
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ))}
    </div>
  );
}
