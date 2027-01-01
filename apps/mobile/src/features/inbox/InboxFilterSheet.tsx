import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxPick,
  forkInboxPicks,
  type ForkInboxPlaces,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { appAtomRegistry } from "../../state/atom-registry";
import type { InboxBots } from "../../state/fork-inbox-list";
import { inboxFiltersAtom, inboxFilterSheetAtom, inboxView } from "../../state/fork-inbox-view";
import { InboxFilterIcon } from "./InboxListTools";

const INDENT = 24;

/** Finds a bot, thread, project or machine among those with open requests. Several can be chosen. */
export function InboxFilterSheet(props: {
  /** Every open request, before the filter. */
  readonly open: readonly ForkInboxEntry[];
  readonly places: ForkInboxPlaces;
  readonly bots: InboxBots;
}) {
  const isOpen = useAtomValue(inboxFilterSheetAtom);
  return isOpen ? <Picker {...props} /> : null;
}

function Picker(props: Parameters<typeof InboxFilterSheet>[0]) {
  const gt = useGT();
  const { places, bots } = props;
  const filters = useAtomValue(inboxFiltersAtom);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const sections = forkInboxPicks(props.open, places, { filters, search, expanded });
  const headings = {
    kind: "",
    bots: gt`Bots`,
    projects: gt`Projects`,
    machines: gt({ context: "computers running the server" })`Machines`,
  };
  const turn = (id: string) =>
    setExpanded((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <Sheet
      title={gt({ context: "verb, narrow the inbox" })`Filter`}
      onClose={() => appAtomRegistry.set(inboxFilterSheetAtom, false)}
    >
      <SheetScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
      >
        <View className="px-4 pb-1 pt-2">
          <AppTextInput
            accessibilityLabel={gt`Filter by`}
            placeholder={gt`Filter by...`}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
            value={search}
            onChangeText={setSearch}
          />
        </View>
        {sections.length === 0 ? (
          <AppText textRole="body" className="px-5 py-4 text-foreground-muted">
            {gt`No matches`}
          </AppText>
        ) : null}
        {sections.map(({ id, picks }) => (
          <View key={id}>
            {headings[id] ? (
              <AppText
                accessibilityRole="header"
                textRole="footnote"
                className="px-5 pb-1 pt-4 font-t3-medium text-foreground-muted"
              >
                {headings[id]}
              </AppText>
            ) : null}
            {picks.map((pick) => (
              <Pick
                key={pick.id}
                pick={pick}
                // Searched, it stands without what it is under.
                under={search.trim() && pick.parent ? places.label(pick.parent) : null}
                places={places}
                bots={bots}
                onTurn={() => turn(pick.id)}
              />
            ))}
          </View>
        ))}
      </SheetScrollView>
    </Sheet>
  );
}

function Pick(props: {
  readonly pick: ForkInboxPick;
  readonly under: string | null;
  readonly places: ForkInboxPlaces;
  readonly bots: InboxBots;
  readonly onTurn: () => void;
}) {
  const gt = useGT();
  const { pick, under } = props;
  return (
    <View className="flex-row items-center" style={{ paddingLeft: pick.depth * INDENT }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={[pick.label, under, pick.count]
          .filter((part) => part !== null)
          .join(", ")}
        accessibilityState={{ checked: pick.chosen }}
        className="min-h-12 min-w-0 flex-1 flex-row items-center gap-3 py-2 pl-5 active:bg-subtle"
        onPress={() => inboxView.toggle(pick.filter)}
      >
        <View className="w-5 items-center">
          <InboxFilterIcon filter={pick.filter} places={props.places} bots={props.bots} size={18} />
        </View>
        <View className="min-w-0 flex-1">
          <AppText textRole="body" numberOfLines={2}>
            {pick.label}
          </AppText>
          {under ? (
            <AppText textRole="footnote" numberOfLines={1} className="text-foreground-muted">
              {under}
            </AppText>
          ) : null}
        </View>
        {pick.chosen ? (
          <SymbolView
            name="checkmark"
            size={16}
            weight="semibold"
            tintColorClassName="accent-primary-text"
          />
        ) : null}
        <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
          {String(pick.count)}
        </AppText>
      </Pressable>
      {/* Every row keeps the room, so the counts line up. */}
      {pick.open === null ? (
        <View className="w-14" />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            pick.open ? gt`Collapse ${{ name: pick.label }}` : gt`Expand ${{ name: pick.label }}`
          }
          accessibilityState={{ expanded: pick.open }}
          className="min-h-12 w-14 items-center justify-center active:opacity-60"
          onPress={props.onTurn}
        >
          <SymbolView
            name={pick.open ? "chevron.down" : "chevron.right"}
            size={13}
            weight="semibold"
            tintColorClassName="accent-foreground-muted"
          />
        </Pressable>
      )}
    </View>
  );
}
