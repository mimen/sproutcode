import { useAtom } from "@effect/atom-react";
import {
  filterForkTasks,
  FORK_TASK_LENGTHS,
  type ForkTaskEntry,
  forkTaskPicks,
  forkTaskPlaceNames,
} from "@t3tools/client-runtime/state/fork-tasks";
import { forkTaskLengthLabel } from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkInboxPlaces } from "@t3tools/client-runtime/state/fork-inbox-filter";
import { useGT, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { cn } from "../../lib/cn";
import type { InboxBots } from "../../state/fork-inbox-list";
import { forkTaskFiltersAtom } from "../../state/fork-tasks";
import { InboxFilterPill } from "../inbox/InboxListControls";
import { ForkBotIcon } from "../threads/forkBotIcon";

function Dropdown(props: {
  readonly name: string;
  readonly value: string;
  readonly chosen: boolean;
  readonly onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.name}
      accessibilityValue={{ text: props.value }}
      hitSlop={6}
      onPress={props.onPress}
    >
      <InboxFilterPill selected={props.chosen}>
        <AppText
          textRole="footnote"
          numberOfLines={1}
          className={cn("max-w-44 font-t3-medium", !props.chosen && "text-foreground-muted")}
        >
          {props.value}
        </AppText>
        <SymbolView
          name="chevron.down"
          size={9}
          weight="semibold"
          tintColorClassName="accent-foreground-muted"
        />
      </InboxFilterPill>
    </Pressable>
  );
}

function BotChoice(props: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly count: number;
  readonly depth: number;
  readonly chosen: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${props.label}, ${props.count}`}
      accessibilityState={{ checked: props.chosen }}
      className="min-h-12 flex-row items-center gap-3 px-5 py-2 active:bg-subtle"
      style={{ paddingStart: 20 + props.depth * 32 }}
      onPress={props.onPress}
    >
      <View className="w-5 items-center">{props.icon}</View>
      <AppText textRole="body" className="min-w-0 flex-1">
        {props.label}
      </AppText>
      {props.chosen ? (
        <SymbolView
          name="checkmark"
          size={16}
          weight="semibold"
          tintColorClassName="accent-primary-text"
        />
      ) : null}
      <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
        {String(props.count)}
      </AppText>
    </Pressable>
  );
}

/** Whose tasks, how long and where. */
export function ForkTaskFilters(props: {
  readonly open: readonly ForkTaskEntry[];
  readonly places: ForkInboxPlaces;
  readonly bots: InboxBots;
}) {
  const gt = useGT();
  const m = useMessages();
  const { open, places } = props;
  const [filters, setFilters] = useAtom(forkTaskFiltersAtom);
  const [sheet, setSheet] = useState<"closed" | "open" | "closing">("closed");
  const { from, length, place } = filters;
  const allBots = gt`All bots`;
  const anywhere = gt`Anywhere`;
  const placeNames = forkTaskPlaceNames(open, place);
  const choose = (next: typeof from) => {
    setFilters({ ...filters, from: next });
    setSheet("closing");
  };
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        className="grow-0"
        contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingVertical: 6 }}
      >
        <Dropdown
          name={gt`Bots`}
          value={from ? places.label(from) : allBots}
          chosen={from !== null}
          onPress={() => setSheet("open")}
        />
        <Menu
          title={gt`Length`}
          actions={FORK_TASK_LENGTHS.map((id) => ({
            id,
            title: forkTaskLengthLabel(id, m),
            state: id === length ? ("on" as const) : ("off" as const),
          }))}
          onPressAction={({ nativeEvent }) => {
            const picked = FORK_TASK_LENGTHS.find((id) => id === nativeEvent.event);
            if (picked) setFilters({ ...filters, length: picked });
          }}
        >
          <Dropdown
            name={gt`Length`}
            value={forkTaskLengthLabel(length, m)}
            chosen={length !== "any"}
          />
        </Menu>
        <Menu
          title={gt`Place`}
          actions={[null, ...placeNames].map((name, index) => ({
            id: String(index),
            title: name ?? anywhere,
            state: name === place ? ("on" as const) : ("off" as const),
          }))}
          onPressAction={({ nativeEvent }) =>
            setFilters({ ...filters, place: placeNames[Number(nativeEvent.event) - 1] ?? null })
          }
        >
          <Dropdown name={gt`Place`} value={place ?? anywhere} chosen={place !== null} />
        </Menu>
      </ScrollView>
      {sheet === "closed" ? null : (
        <Sheet title={gt`Bots`} open={sheet === "open"} onClose={() => setSheet("closed")}>
          <SheetScrollView>
            <BotChoice
              icon={<SymbolView name="robot" size={18} tintColorClassName="accent-icon-muted" />}
              label={allBots}
              count={filterForkTasks(open, places, { ...filters, from: null }).length}
              depth={0}
              chosen={from === null}
              onPress={() => choose(null)}
            />
            {forkTaskPicks(open, places, filters).map((pick) => (
              <BotChoice
                key={pick.id}
                icon={
                  pick.filter.level === "department" ? (
                    <SymbolView
                      name="list.bullet.indent"
                      size={18}
                      tintColorClassName="accent-icon-muted"
                    />
                  ) : (
                    <ForkBotIcon bot={props.bots.of(pick.filter.key)} size={18} />
                  )
                }
                label={pick.label}
                count={pick.count}
                depth={pick.depth}
                chosen={pick.chosen}
                onPress={() => choose(pick.filter)}
              />
            ))}
          </SheetScrollView>
        </Sheet>
      )}
    </>
  );
}
