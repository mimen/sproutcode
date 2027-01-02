import { useAtomValue } from "@effect/atom-react";
import {
  arrangeForkInbox,
  createForkInboxPlaces,
  type ForkInboxFilter,
  type ForkInboxGroupBy,
  type ForkInboxSort,
  filterForkInbox,
  toggleForkInboxFilter,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import { forkInboxAt, type ForkInboxPlace } from "@t3tools/client-runtime/state/fork-inbox-folders";
import {
  forkInboxBotKey,
  matchesForkInboxSearch,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react-native";

import {
  forkInboxGroupedBy,
  forkInboxOrder,
  type ForkPreferences,
} from "../persistence/forkPreferences";
import { appAtomRegistry } from "./atom-registry";
import { useProjects, useThreadShells } from "./entities";
import {
  type ForkInbox,
  inboxBotsAtom,
  type InboxBots,
  useInboxBots,
  usePlacedInbox,
} from "./fork-inbox-list";
import { mobilePreferencesAtom, saveMobilePreferences } from "./preferences";
import { environmentSummariesAtom } from "./presentation";
import { useMobileProjectGroupingSettings } from "./project-grouping";

/** fork: inbox. What the user narrowed the Inbox to, and how it is arranged. */

/** Kept, so an item's page goes on to the next one the list shows. Gone with the app, as on the web. */
export const inboxFiltersAtom = Atom.make<readonly ForkInboxFilter[]>([]).pipe(Atom.keepAlive);
/** The filter sheet, which the bar opens and the list draws. */
export const inboxFilterSheetAtom = Atom.make(false).pipe(Atom.keepAlive);

/** Which place of the Inbox is open. Its tab, its items and what follows an answer all keep to it. */
export const inboxPlaceAtom = Atom.make<ForkInboxPlace>("inbox").pipe(Atom.keepAlive);
/** The list of places, which the title opens and the list draws. */
export const inboxPlaceSheetAtom = Atom.make(false).pipe(Atom.keepAlive);

const orderAtom = Atom.make((get) => {
  const preferences = get(mobilePreferencesAtom);
  const saved = AsyncResult.isSuccess(preferences) ? preferences.value : {};
  return forkInboxOrder(saved, get(inboxPlaceAtom));
});
export const useInboxOrder = () => useAtomValue(orderAtom);

const save = (order: ForkPreferences) =>
  void runAtomCommand(appAtomRegistry, saveMobilePreferences, order);
export const inboxView = {
  place: (place: ForkInboxPlace) => appAtomRegistry.set(inboxPlaceAtom, place),
  toggle: (filter: ForkInboxFilter) =>
    appAtomRegistry.update(inboxFiltersAtom, (filters) => toggleForkInboxFilter(filters, filter)),
  group: (next: ForkInboxGroupBy) =>
    save(forkInboxGroupedBy(next, appAtomRegistry.get(inboxPlaceAtom))),
  sort: (forkInboxSort: ForkInboxSort) => save({ forkInboxSort }),
  unfilter: () => appAtomRegistry.set(inboxFiltersAtom, []),
  clear: () => {
    appAtomRegistry.set(inboxFiltersAtom, []);
    inboxView.group("priority");
    save({ forkInboxSort: "due" });
  },
};

/** Which bot, department, project and machine each request and task comes from. */
export function useForkInboxPlaces() {
  const shells = useThreadShells();
  const bots = useAtomValue(inboxBotsAtom);
  const projects = useProjects();
  const projectGrouping = useMobileProjectGroupingSettings();
  const machines = useAtomValue(environmentSummariesAtom);
  const m = useMessages();
  return createForkInboxPlaces({ shells, bots, projects, projectGrouping, machines, m });
}

const matches = (entry: ForkInbox["updates"][number], bots: InboxBots, words: string) =>
  `${entry.text}\n${bots.name(forkInboxBotKey(entry))}`.toLowerCase().includes(words);

/** The Inbox as the list reads, which the pages of its items follow. */
export function useArrangedInbox(whole: ForkInbox, search = "") {
  const filters = useAtomValue(inboxFiltersAtom);
  const { group, sort } = useInboxOrder();
  const places = useForkInboxPlaces();
  const bots = useInboxBots();
  const place = useAtomValue(inboxPlaceAtom);
  const here = forkInboxAt(whole, place);
  const inbox = filterForkInbox(here, places, filters);
  const { nowMs } = inbox;
  const words = search.toLowerCase();
  const visible = words
    ? inbox.open.filter((entry) =>
        matchesForkInboxSearch(entry, bots.name(forkInboxBotKey(entry)), words),
      )
    : inbox.open;
  const placed = usePlacedInbox(inbox, {
    open: visible,
    updates: words ? inbox.updates.filter((update) => matches(update, bots, words)) : inbox.updates,
  });
  return {
    place,
    /** What the place holds, before the filter. */
    here,
    inbox,
    placed,
    places,
    filters,
    arranged: {
      groups: arrangeForkInbox(visible, { group, sort, places, nowMs }),
      group,
      // One bot may fill a place of its own kind. Only a mixed list is kept from that.
      fold:
        place === "inbox" &&
        words === "" &&
        filters.length === 0 &&
        group !== "bot" &&
        sort === "due",
    },
  };
}
