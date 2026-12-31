import { useAtom } from "@effect/atom-react";
import { forkBotSymbol } from "@t3tools/client-runtime/state/fork-bots-section";
import {
  forkInboxFilterId,
  type ForkInboxPick,
  type ForkInboxPlaces,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import { forkTaskLengthLabel } from "@t3tools/client-runtime/state/fork-task-text";
import {
  filterForkTasks,
  FORK_TASK_LENGTHS,
  type ForkTaskEntry,
  forkTaskPicks,
  forkTaskPlaceNames,
} from "@t3tools/client-runtime/state/fork-tasks";
import { msg } from "gt-i18n";

import { useMessages } from "../../i18n/messages.ts";
import { useInboxBotBriefs } from "../../state/forkInboxList.ts";
import { taskFiltersAtom } from "../../state/forkTasks.ts";
import type { MenuItem } from "../../ui/MenuButton.tsx";
import { ChipRow, FilterMenuChip } from "../../ui/MenuChips.tsx";

/** Which bots, how long, and where. */
export function TaskFilters(props: {
  readonly tasks: readonly ForkTaskEntry[];
  readonly places: ForkInboxPlaces;
}) {
  const { tasks, places } = props;
  const m = useMessages();
  const briefs = useInboxBotBriefs();
  const [filters, setFilters] = useAtom(taskFiltersAtom);
  const { from, length, place } = filters;
  const picks = forkTaskPicks(tasks, places, filters);
  const allBots = m(msg("All bots"));
  const anywhere = m(msg({ context: "a filter, tasks at any place" })`Anywhere`);
  const lengthTitle = m(msg({ context: "how long a task takes" })`Length`);
  const placeTitle = m(msg({ context: "where a task is done" })`Place`);
  const placeNames = forkTaskPlaceNames(tasks, place);

  // The native menu has no levels, so a department heads its own section.
  const pickItem = (pick: ForkInboxPick): MenuItem => {
    const { level, key } = pick.filter;
    const name = pick.label;
    const symbol = level === "bot" ? forkBotSymbol(briefs.get(key)?.icon) : null;
    const title = level === "department" ? m(msg`All of ${{ name }}`) : name;
    return {
      id: forkInboxFilterId(pick.filter),
      title: `${title} (${pick.count})`,
      group:
        level === "department"
          ? name
          : pick.parent
            ? places.label(pick.parent)
            : m(msg({ context: "bots without a department" })`Other bots`),
      on: pick.chosen,
      ...(symbol ? { systemImage: symbol } : {}),
    };
  };
  const allCount = filterForkTasks(tasks, places, { ...filters, from: null }).length;
  const fromLabel = from ? places.label(from) : allBots;
  const lengthLabel = forkTaskLengthLabel(length, m);
  return (
    <ChipRow>
      <FilterMenuChip
        key="from"
        label={fromLabel}
        accessibilityTitle={`${m(msg("Bots"))}: ${fromLabel}`}
        active={from !== null}
        items={[
          { id: "", title: `${allBots} (${allCount})`, group: "", on: from === null },
          ...picks.map(pickItem),
        ]}
        onSelect={(id) => {
          const pick = picks.find(({ filter }) => forkInboxFilterId(filter) === id);
          setFilters({ ...filters, from: pick?.filter ?? null });
        }}
      />
      <FilterMenuChip
        key="length"
        label={lengthLabel}
        accessibilityTitle={`${lengthTitle}: ${lengthLabel}`}
        active={length !== "any"}
        items={FORK_TASK_LENGTHS.map((id) => ({
          id,
          title: forkTaskLengthLabel(id, m),
          group: lengthTitle,
          on: id === length,
        }))}
        onSelect={(id) => {
          const picked = FORK_TASK_LENGTHS.find((each) => each === id);
          if (picked) setFilters({ ...filters, length: picked });
        }}
      />
      <FilterMenuChip
        key="place"
        label={place ?? anywhere}
        accessibilityTitle={`${placeTitle}: ${place ?? anywhere}`}
        active={place !== null}
        items={[
          { id: "", title: anywhere, group: placeTitle, on: place === null },
          ...placeNames.map((name) => ({
            id: name,
            title: name,
            group: placeTitle,
            on: name === place,
          })),
        ]}
        onSelect={(id) => setFilters({ ...filters, place: id || null })}
      />
    </ChipRow>
  );
}
