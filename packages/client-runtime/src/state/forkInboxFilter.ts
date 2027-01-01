import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkBot } from "@t3tools/contracts/forkBots";
import { isForkInboxThreadSource } from "@t3tools/contracts/forkInboxList";
import { type M, msg } from "gt-i18n";

import { forkThreadOwnerIds } from "../forkOwnerItem.ts";
import { forkInboxBotNames, type ForkInboxView } from "./forkInboxAtoms.ts";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  type ForkInboxGroup,
  type ForkInboxGrouping,
  groupForkInbox,
} from "./forkInboxList.ts";
import type { EnvironmentProject, EnvironmentThreadShell } from "./models.ts";
import {
  deriveLogicalProjectKeyFromSettings,
  deriveProjectGroupLabel,
  type ProjectGroupingSettings,
} from "./projectGrouping.ts";

/** Fork: narrowing, grouping and sorting the Inbox, the same on every client. */

const LEVELS = ["kind", "quick", "department", "bot", "thread", "project", "machine"] as const;
export type ForkInboxFilterLevel = (typeof LEVELS)[number];
export interface ForkInboxFilter {
  readonly level: ForkInboxFilterLevel;
  readonly key: string;
}
export const forkInboxFilterId = ({ level, key }: ForkInboxFilter) => `${level}\n${key}`;

type Asked = {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly botId: string;
  /** Only a request can be. */
  readonly quick?: boolean | undefined;
};
/** Every key an entry answers to. An owned thread also answers to its bots and their departments. */
type Place = Readonly<Record<ForkInboxFilterLevel, readonly string[]>>;

/** Where each entry comes from, and what the places are called. */
export function createForkInboxPlaces(input: {
  readonly shells: readonly EnvironmentThreadShell[];
  readonly bots: ReadonlyMap<string, ForkBot>;
  readonly projects: readonly EnvironmentProject[];
  readonly projectGrouping: ProjectGroupingSettings;
  readonly machines: readonly {
    readonly environmentId: EnvironmentId;
    readonly environmentLabel: string;
  }[];
  readonly m: M;
}) {
  const { bots, m } = input;
  const names = forkInboxBotNames(bots, input.shells);
  const shells = new Map(
    input.shells.map((shell) => [`${shell.environmentId}\n${shell.id}`, shell]),
  );
  const machines = new Map<string, string>(
    input.machines.map((machine) => [machine.environmentId, machine.environmentLabel]),
  );
  const projectKeys = new Map<string, string>();
  const members = new Map<string, EnvironmentProject[]>();
  for (const project of input.projects) {
    const key = deriveLogicalProjectKeyFromSettings(project, input.projectGrouping);
    projectKeys.set(`${project.environmentId}\n${project.id}`, key);
    const known = members.get(key);
    if (known) known.push(project);
    else members.set(key, [project]);
  }

  const place = (entry: Asked): Omit<Place, "quick"> => {
    const { environmentId } = entry;
    const shell = shells.get(`${environmentId}\n${entry.threadId}`);
    const source = forkInboxBotKey(entry);
    const isThread = isForkInboxThreadSource(entry.botId);
    const owners = !isThread
      ? [source]
      : (shell ? forkThreadOwnerIds(shell) : []).flatMap((id) => {
          const botId = shells.get(`${environmentId}\n${id}`)?.botId;
          return botId ? [forkInboxBotKey({ environmentId, botId })] : [];
        });
    const project = shell && projectKeys.get(`${environmentId}\n${shell.projectId}`);
    return {
      kind: [isThread ? "thread" : "bot"],
      department: [
        ...new Set(
          owners.flatMap((key) => {
            const name = bots.get(key)?.group?.trim();
            return name ? [name] : [];
          }),
        ),
      ],
      bot: owners,
      thread: isThread ? [source] : [],
      project: project === undefined ? [] : [project],
      machine: [environmentId],
    };
  };
  const known = new Map<string, Place & { readonly quickly: Place }>();
  return {
    of(entry: Asked): Place {
      const id = `${entry.environmentId}\n${entry.threadId}\n${entry.botId}`;
      let found = known.get(id);
      if (!found) {
        const from = place(entry);
        found = { ...from, quick: [], quickly: { ...from, quick: ["quick"] } };
        known.set(id, found);
      }
      return entry.quick ? found.quickly : found;
    },
    department: (bot: string) => bots.get(bot)?.group?.trim() || null,
    /** A project to draw the icon of, for one that may be on several machines. */
    project: (key: string) => members.get(key)?.[0] ?? null,
    label({ level, key }: ForkInboxFilter): string {
      switch (level) {
        case "kind":
          return key === "bot" ? m(msg("Bots only")) : m(msg("Threads only"));
        case "quick":
          return m(msg("Quick"));
        case "department":
          return key;
        case "bot":
        case "thread":
          return names.name(key);
        case "machine":
          return machines.get(key) ?? key;
        case "project": {
          const group = members.get(key);
          return group
            ? deriveProjectGroupLabel({
                groupKey: key,
                representative: group[0]!,
                members: group,
              })
            : m(msg("No project"));
        }
      }
    },
  };
}
export type ForkInboxPlaces = ReturnType<typeof createForkInboxPlaces>;

/** The levels that rule an entry out. Two filters of one level widen, two levels narrow. */
function ruledOutBy(place: Place, chosen: ReadonlyMap<ForkInboxFilterLevel, ReadonlySet<string>>) {
  const levels: ForkInboxFilterLevel[] = [];
  for (const [level, keys] of chosen)
    if (!place[level].some((key) => keys.has(key))) levels.push(level);
  return levels;
}

function byLevel(filters: readonly ForkInboxFilter[]) {
  const chosen = new Map<ForkInboxFilterLevel, Set<string>>();
  for (const { level, key } of filters) {
    const keys = chosen.get(level);
    if (keys) keys.add(key);
    else chosen.set(level, new Set([key]));
  }
  return chosen;
}

export function filterForkInboxRows<T extends Asked>(
  rows: readonly T[],
  places: ForkInboxPlaces,
  filters: readonly ForkInboxFilter[],
): readonly T[] {
  if (filters.length === 0) return rows;
  const chosen = byLevel(filters);
  return rows.filter((row) => ruledOutBy(places.of(row), chosen).length === 0);
}

/** The whole Inbox with only the requests and the news that are kept, wherever they stand in it. */
export function narrowForkInbox<T extends ForkInboxView>(
  inbox: T,
  keepRequest: (entry: ForkInboxEntry) => boolean,
  keepNews: (news: Asked) => boolean,
): T {
  const narrow = <
    Part extends Pick<
      ForkInboxView,
      "open" | "bots" | "snoozed" | "waiting" | "updates" | "briefings"
    >,
  >(
    part: Part,
  ) => ({
    ...part,
    open: part.open.filter(keepRequest),
    bots: part.bots.filter(keepRequest),
    snoozed: part.snoozed.filter(keepRequest),
    waiting: part.waiting.filter(keepRequest),
    updates: part.updates.filter(keepNews),
    briefings: part.briefings.filter(keepNews),
  });
  return { ...narrow(inbox), deprioritized: narrow(inbox.deprioritized) };
}

/** The whole Inbox narrowed, so its updates, reports and counts follow the filter too. */
export function filterForkInbox<T extends ForkInboxView>(
  inbox: T,
  places: ForkInboxPlaces,
  filters: readonly ForkInboxFilter[],
): T {
  if (filters.length === 0) return inbox;
  const chosen = byLevel(filters);
  const keep = (row: Asked) => ruledOutBy(places.of(row), chosen).length === 0;
  return narrowForkInbox(inbox, keep, keep);
}

export const toggleForkInboxFilter = (
  filters: readonly ForkInboxFilter[],
  filter: ForkInboxFilter,
): readonly ForkInboxFilter[] => {
  const id = forkInboxFilterId(filter);
  const rest = filters.filter((other) => forkInboxFilterId(other) !== id);
  if (rest.length < filters.length) return rest;
  return [...rest, filter].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
};

export interface ForkInboxPick {
  /** Its place in the tree. A thread two bots own is listed under each. */
  readonly id: string;
  readonly filter: ForkInboxFilter;
  readonly label: string;
  /** What choosing it would show, with the filters of other levels applied. */
  readonly count: number;
  readonly depth: number;
  readonly parent: ForkInboxFilter | null;
  readonly chosen: boolean;
  /** Null without anything under it. */
  readonly open: boolean | null;
}
export interface ForkInboxPickSection {
  readonly id: "kind" | "bots" | "projects" | "machines";
  readonly picks: readonly ForkInboxPick[];
}

type Node = { readonly filter: ForkInboxFilter; readonly children: Map<string, Node> };
const nodeIn = (nodes: Map<string, Node>, level: ForkInboxFilterLevel, key: string) => {
  const id = forkInboxFilterId({ level, key });
  let node = nodes.get(id);
  if (!node) nodes.set(id, (node = { filter: { level, key }, children: new Map() }));
  return node;
};

/** What the filter picker lists: only what has open requests. A search looks through every level. */
export function forkInboxPicks(
  open: readonly Asked[],
  places: ForkInboxPlaces,
  options: {
    readonly filters: readonly ForkInboxFilter[];
    readonly search: string;
    readonly expanded: Pick<ReadonlySet<string>, "has">;
  },
): readonly ForkInboxPickSection[] {
  const chosen = byLevel(options.filters);
  const search = options.search.trim().toLowerCase();
  const counts = new Map<string, number>();
  const kinds = new Map<string, Node>();
  const bots = new Map<string, Node>();
  const projects = new Map<string, Node>();
  const machines = new Map<string, Node>();
  for (const entry of open) {
    const place = places.of(entry);
    const out = ruledOutBy(place, chosen);
    for (const level of LEVELS) {
      // An entry only its own level rules out still counts: another choice there would add it.
      if (out.some((other) => other !== level)) continue;
      for (const key of place[level]) {
        const id = forkInboxFilterId({ level, key });
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    for (const key of place.kind) nodeIn(kinds, "kind", key);
    for (const key of place.quick) nodeIn(kinds, "quick", key);
    for (const key of place.machine) nodeIn(machines, "machine", key);
    for (const key of place.bot) {
      const department = places.department(key);
      const bot = nodeIn(
        department ? nodeIn(bots, "department", department).children : bots,
        "bot",
        key,
      );
      for (const thread of place.thread) nodeIn(bot.children, "thread", thread);
    }
    for (const key of place.project) {
      const project = nodeIn(projects, "project", key);
      // An owned thread is listed under its bot.
      if (place.bot.length === 0)
        for (const thread of place.thread) nodeIn(project.children, "thread", thread);
    }
  }

  const flatten = (
    nodes: ReadonlyMap<string, Node>,
    depth = 0,
    parent: ForkInboxPick | null = null,
  ): ForkInboxPick[] =>
    Array.from(nodes.values(), (node) => ({ node, label: places.label(node.filter) }))
      .sort(
        (a, b) =>
          LEVELS.indexOf(a.node.filter.level) - LEVELS.indexOf(b.node.filter.level) ||
          a.label.localeCompare(b.label, undefined, { numeric: true }),
      )
      .flatMap(({ node, label }) => {
        const key = forkInboxFilterId(node.filter);
        const id = parent ? `${parent.id}\n${key}` : key;
        const isOpen = options.expanded.has(id);
        const pick: ForkInboxPick = {
          id,
          filter: node.filter,
          label,
          count: counts.get(key) ?? 0,
          depth: search ? 0 : depth,
          parent: parent?.filter ?? null,
          chosen: chosen.get(node.filter.level)?.has(node.filter.key) === true,
          open: search || node.children.size === 0 ? null : isOpen,
        };
        const shown =
          (pick.count > 0 || pick.chosen) && (!search || label.toLowerCase().includes(search));
        const children = search || isOpen ? flatten(node.children, depth + 1, pick) : [];
        return shown ? [pick, ...children] : children;
      });
  return [
    { id: "kind" as const, picks: flatten(kinds) },
    { id: "bots" as const, picks: flatten(bots) },
    { id: "projects" as const, picks: flatten(projects) },
    // One machine is no choice.
    { id: "machines" as const, picks: machines.size > 1 ? flatten(machines) : [] },
  ].filter(({ picks }) => picks.length > 0);
}

export type ForkInboxGroupBy = ForkInboxGrouping | "project" | "none";
export type ForkInboxSort = "due" | "newest" | "oldest";

/** `entries` come by due date. A group stands where its first entry does. */
export function arrangeForkInbox<T extends ForkInboxEntry>(
  entries: readonly T[],
  options: {
    readonly group: ForkInboxGroupBy;
    readonly sort: ForkInboxSort;
    readonly places: ForkInboxPlaces;
    readonly nowMs: number;
  },
): ForkInboxGroup<T>[] {
  const { group, sort, places, nowMs } = options;
  const direction = sort === "newest" ? -1 : 1;
  const sorted =
    sort === "due"
      ? entries
      : entries
          .map((entry) => ({ entry, at: Date.parse(entry.createdAt) }))
          .sort((a, b) => direction * (a.at - b.at))
          .map(({ entry }) => entry);
  if (group === "none") return sorted.length ? [{ key: "none", entries: sorted, bare: true }] : [];
  if (group === "priority") {
    const order = ["today", "week", "whenever"];
    return groupForkInbox(sorted, group, nowMs).sort(
      (a, b) => order.indexOf(a.key) - order.indexOf(b.key),
    );
  }
  const groupBy = (rows: readonly T[], keyOf: (entry: T) => string) => {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
      const key = keyOf(row);
      const members = groups.get(key);
      if (members) members.push(row);
      else groups.set(key, [row]);
    }
    return Array.from(groups, ([key, members]) => ({ key, entries: members }));
  };
  if (group === "kind") return groupBy(sorted, (entry) => entry.category);
  if (group === "project") return groupBy(sorted, (entry) => places.of(entry).project[0] ?? "");
  return groupBy(sorted, (entry) => places.of(entry).bot[0] ?? forkInboxBotKey(entry)).flatMap(
    ({ key, entries: rows }) => {
      const own = rows.filter((entry) => forkInboxBotKey(entry) === key);
      const owned = rows.filter((entry) => forkInboxBotKey(entry) !== key);
      return [
        { key, entries: own, ...(owned.length ? { nested: owned } : {}) },
        ...groupBy(owned, forkInboxBotKey).map((thread) => ({ ...thread, depth: 1 as const })),
      ];
    },
  );
}
