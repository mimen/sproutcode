import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxFilter,
  forkInboxFilterId,
  type ForkInboxGroupBy,
  type ForkInboxPlaces,
  type ForkInboxSort,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  forkInboxPlaceCount,
  forkInboxPlaceLabels,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { isForkInboxMessagePlace } from "@t3tools/client-runtime/state/fork-inbox-messages";
import { forkInboxKeyThread } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT, useMessages } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { ProjectFavicon } from "../../components/ProjectFavicon";
import { cn } from "../../lib/cn";
import { appAtomRegistry } from "../../state/atom-registry";
import { type InboxBots, useForkInbox } from "../../state/fork-inbox-list";
import {
  inboxFiltersAtom,
  inboxFilterSheetAtom,
  inboxPlaceAtom,
  inboxPlaceSheetAtom,
  inboxView,
  useInboxOrder,
} from "../../state/fork-inbox-view";
import { startInboxSelection } from "./InboxSelect";
import { ForkBotIcon } from "../threads/forkBotIcon";

const GROUP_ICON = "rectangle.grid.1x2";
const SORT_ICON = "arrow.up.arrow.down";
const openSheet = () => appAtomRegistry.set(inboxFilterSheetAtom, true);

type Choices<T extends string> = readonly (readonly [T, string])[];

/** What the list can be arranged by, in the web's words. */
function useChoices() {
  const gt = useGT();
  const messages = isForkInboxMessagePlace(useAtomValue(inboxPlaceAtom));
  return {
    groups: [
      ["priority", gt`Due date`],
      ["kind", gt`Kind`],
      ["bot", gt`Bot or thread`],
      ["project", gt`Project`],
      ...(messages
        ? ([
            ["turn", gt`Whose turn it is`],
            ["topic", gt`What it's about`],
          ] as const)
        : []),
      ["none", gt`No groups`],
    ] satisfies Choices<ForkInboxGroupBy>,
    sorts: [
      ["due", gt`Due date`],
      ["newest", gt`Newest`],
      ["oldest", gt`Oldest`],
    ] satisfies Choices<ForkInboxSort>,
    names: {
      filter: gt({ context: "verb, narrow the inbox" })`Filter`,
      group: gt({ context: "verb, arrange the list under headings" })`Group`,
      sort: gt({ context: "verb, order the list" })`Sort`,
    },
  };
}

function ChoiceMenu<T extends string>(props: {
  readonly title: string;
  readonly choices: Choices<T>;
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly children: ReactNode;
}) {
  return (
    <Menu
      // iOS lays a button of its own over what is in here. Without a name it is only "button".
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${props.title}, ${props.choices.find(([id]) => id === props.value)![1]}`}
      title={props.title}
      actions={props.choices.map(([id, title]) => ({
        id,
        title,
        state: id === props.value ? ("on" as const) : ("off" as const),
      }))}
      onPressAction={({ nativeEvent }) => {
        const picked = props.choices.find(([id]) => id === nativeEvent.event);
        if (picked) props.onChange(picked[0]);
      }}
    >
      {props.children}
    </Menu>
  );
}

/** The size the bar's own title stops growing at. */
const MAX_SCALE = 1.2;

function Tool(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      disabled={props.disabled}
      hitSlop={{ left: 8, right: 8 }}
      className={cn(
        "min-h-[44px] flex-row items-center px-2 active:opacity-60",
        props.disabled && "opacity-45",
      )}
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={21}
        weight="medium"
        tintColorClassName="accent-foreground-muted"
      />
    </Pressable>
  );
}

/** The place the list shows, which opens the others. */
function PlaceTitle() {
  const gt = useGT();
  const place = useAtomValue(inboxPlaceAtom);
  const label = forkInboxPlaceLabels(useMessages())[place];
  const total = forkInboxPlaceCount(useForkInbox(), place);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`${{ place: label }}, ${{ count: total }}. Choose a place`}
      className="min-h-[44px] shrink flex-row items-center gap-1.5 active:opacity-60"
      onPress={() => appAtomRegistry.set(inboxPlaceSheetAtom, true)}
    >
      <AppText
        textRole="body"
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_SCALE}
        className="shrink font-t3-bold"
      >
        {label}
      </AppText>
      <AppText
        textRole="footnote"
        maxFontSizeMultiplier={MAX_SCALE}
        className="tabular-nums text-foreground-muted"
      >
        {String(total)}
      </AppText>
      <SymbolView
        name="chevron.down"
        size={12}
        weight="semibold"
        tintColorClassName="accent-foreground-muted"
      />
    </Pressable>
  );
}

/** Group and Sort in one menu. Two buttons would leave no room for the longest name beside them. */
function ArrangeMenu() {
  const gt = useGT();
  const { groups, sorts, names } = useChoices();
  const { group, sort } = useInboxOrder();
  const section = <T extends string>(
    id: string,
    title: string,
    choices: Choices<T>,
    value: T,
    onChange: (value: T) => void,
  ) => ({
    action: {
      id,
      title,
      displayInline: true,
      subactions: choices.map(([choice, label]) => ({
        id: `${id}:${choice}`,
        title: label,
        state: choice === value ? ("on" as const) : ("off" as const),
      })),
    },
    pick: (event: string) => {
      const picked = choices.find(([choice]) => `${id}:${choice}` === event);
      if (picked) onChange(picked[0]);
    },
  });
  const sections = [
    section("group", names.group, groups, group, inboxView.group),
    section("sort", names.sort, sorts, sort, inboxView.sort),
  ];
  const label = gt({ context: "verb, group and sort the list" })`Arrange`;
  return (
    <Menu
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      actions={[
        {
          id: "select",
          title: gt({ context: "verb, pick several" })`Select`,
          image: "checkmark.circle",
        },
        ...sections.map(({ action }) => action),
      ]}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === "select") return startInboxSelection();
        for (const { pick } of sections) pick(nativeEvent.event);
      }}
    >
      <Tool icon={SORT_ICON} label={label} />
    </Menu>
  );
}

/** The place, and what can be done to its list. They say nothing of what is set, and so never move. */
export function InboxListTools() {
  const { names } = useChoices();
  const filters = useAtomValue(inboxFiltersAtom);
  const { open } = useForkInbox();
  return (
    // The bar gives this a little more width than is free beside its own buttons.
    <View className="flex-row items-center gap-2 pr-3">
      <PlaceTitle />
      <Tool
        icon="line.3.horizontal.decrease"
        label={names.filter}
        disabled={open.length === 0 && filters.length === 0}
        onPress={openSheet}
      />
      <ArrangeMenu />
    </View>
  );
}

export function InboxFilterIcon(props: {
  readonly filter: ForkInboxFilter;
  readonly places: ForkInboxPlaces;
  readonly bots: InboxBots;
  readonly size: number;
}) {
  const { size } = props;
  const { level, key } = props.filter;
  const symbol = (name: AppSymbolName) => (
    <SymbolView name={name} size={size} tintColorClassName="accent-foreground-muted" />
  );
  switch (level) {
    case "kind":
      return symbol(key === "bot" ? "robot" : "bubble.left");
    case "quick":
      return symbol("bolt.fill");
    case "department":
      return symbol("list.bullet.indent");
    case "machine":
      return symbol("desktopcomputer");
    case "bot":
    case "thread":
      // A thread no bot owns is in the same list under its own key.
      if (forkInboxKeyThread(key)) return symbol("bubble.left");
      return <ForkBotIcon bot={{ icon: props.bots.of(key)?.icon }} size={size} />;
    case "project": {
      const project = props.places.project(key);
      return project ? (
        <ProjectFavicon
          environmentId={project.environmentId}
          projectTitle={project.title}
          workspaceRoot={project.workspaceRoot}
          faviconPath={project.faviconPath}
          projectIcon={project.projectIcon}
          size={size}
        />
      ) : null;
    }
  }
}

/** The name of a chip, which opens where it was set. */
function ChipName(props: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      className="min-h-[36px] shrink flex-row items-center gap-1.5 pl-3 active:opacity-60"
      onPress={props.onPress}
    >
      {props.icon}
      <AppText textRole="footnote" numberOfLines={1} className="max-w-56 shrink font-t3-medium">
        {props.label}
      </AppText>
    </Pressable>
  );
}

/** Its name, and a cross that takes it away. */
function Chip(props: {
  readonly label: string;
  /** Group and Sort arrange the list, so they are filled. A filter narrows it and is outlined. */
  readonly arranges?: boolean;
  readonly onRemove: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  return (
    <View
      className={cn(
        "max-w-full flex-row items-center rounded-xl border",
        props.arranges ? "border-transparent bg-foreground/[0.07]" : "border-border bg-card",
      )}
    >
      {props.children}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Remove ${{ name: props.label }}`}
        hitSlop={{ top: 4, bottom: 4, right: 4 }}
        className="min-h-[36px] w-9 items-center justify-center active:opacity-60"
        onPress={props.onRemove}
      >
        <SymbolView
          name="xmark"
          size={11}
          weight="medium"
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
    </View>
  );
}

const chipIcon = (name: AppSymbolName) => (
  <SymbolView name={name} size={14} tintColorClassName="accent-foreground-muted" />
);

/** What is set on the list, on lines of its own that are there only then. */
export function InboxListChips(props: {
  readonly places: ForkInboxPlaces;
  readonly bots: InboxBots;
}) {
  const gt = useGT();
  const { groups, sorts, names } = useChoices();
  const { group, sort } = useInboxOrder();
  const filters = useAtomValue(inboxFiltersAtom);
  const { height } = useWindowDimensions();
  const grouped = group !== "priority";
  const sorted = sort !== "due";
  const set = filters.length + Number(grouped) + Number(sorted);
  if (set === 0) return null;
  return (
    <ScrollView
      accessibilityLabel={gt`Set on this list`}
      className="grow-0"
      style={{ maxHeight: height * 0.25 }}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
        paddingHorizontal: 16,
        paddingTop: 2,
        paddingBottom: 8,
      }}
    >
      {filters.map((filter) => {
        const label = props.places.label(filter);
        return (
          <Chip
            key={forkInboxFilterId(filter)}
            label={label}
            onRemove={() => inboxView.toggle(filter)}
          >
            <ChipName
              icon={
                <InboxFilterIcon
                  filter={filter}
                  places={props.places}
                  bots={props.bots}
                  size={14}
                />
              }
              label={label}
              onPress={openSheet}
            />
          </Chip>
        );
      })}
      {grouped ? (
        <Chip arranges label={names.group} onRemove={() => inboxView.group("priority")}>
          <ChoiceMenu title={names.group} choices={groups} value={group} onChange={inboxView.group}>
            <ChipName icon={chipIcon(GROUP_ICON)} label={groups.find(([id]) => id === group)![1]} />
          </ChoiceMenu>
        </Chip>
      ) : null}
      {sorted ? (
        <Chip arranges label={names.sort} onRemove={() => inboxView.sort("due")}>
          <ChoiceMenu title={names.sort} choices={sorts} value={sort} onChange={inboxView.sort}>
            <ChipName icon={chipIcon(SORT_ICON)} label={sorts.find(([id]) => id === sort)![1]} />
          </ChoiceMenu>
        </Chip>
      ) : null}
      {set > 2 ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-[36px] justify-center px-2.5 active:opacity-60"
          onPress={inboxView.clear}
        >
          <AppText textRole="footnote" className="text-foreground-muted">
            {gt`Clear all`}
          </AppText>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
