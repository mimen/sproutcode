import { LegendList } from "@legendapp/list/react-native";
import { forkInboxStanding } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import { matchesForkInboxBriefing } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  type ForkInboxFoot,
  type ForkInboxPhoneRow,
  forkInboxPhoneRows,
} from "@t3tools/client-runtime/state/fork-inbox-phone-stream";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxShowsLogos } from "@t3tools/client-runtime/state/fork-inbox-row";
import { forkInboxBriefingOpen } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { FORK_GOOD_TO_KNOW } from "@t3tools/client-runtime/state/fork-inbox-stream";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import IconServerOff from "@tabler/icons-react-native/IconServerOff";
import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxPlaceLabels,
  isForkInboxMixed,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { forkInboxMessageGroupLabel } from "@t3tools/client-runtime/state/fork-inbox-messages";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { withUniwind } from "uniwind";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { environmentCatalog } from "../../connection/catalog";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  inboxActions,
  inboxAtoms,
  inboxReadingAtom,
  useForkInbox,
  useInboxBots,
} from "../../state/fork-inbox-list";
import { inboxPlaceAtom, inboxView, useArrangedInbox } from "../../state/fork-inbox-view";
import { useAtomCommand } from "../../state/use-atom-command";
import { SwipeableScrollGateProvider, useSwipeableScrollGate } from "../home/thread-swipe-actions";
import { useAdaptiveWorkspaceLayout } from "../layout/AdaptiveWorkspaceLayout";
import { CustomSnoozeSheet } from "../threads/CustomSnoozeSheet";
import {
  InboxKindIcon,
  InboxReportIcon,
  useInboxKinds,
  useInboxMoment,
  useInboxTime,
} from "./InboxFacts";
import {
  InboxEntryRow,
  InboxFold,
  InboxFootRow,
  InboxHeading,
  InboxLine,
  InboxLogos,
  InboxOneKind,
  InboxPill,
  InboxReportRow,
} from "./InboxRow";
import { InboxFilterSheet } from "./InboxFilterSheet";
import { InboxFilterIcon, InboxListChips, InboxListTools } from "./InboxListTools";
import { useInboxLastMessages } from "./useInboxLastMessages";
import { InboxPlaceSheet } from "./InboxPlaceSheet";
import { InboxListToast } from "./InboxToast";
import { InboxRowsSwipe, InboxUpdateRow } from "./InboxUpdateRow";

const FOOT_ICONS: Record<ForkInboxFoot, AppSymbolName> = {
  quiet: "newspaper",
  allQuiet: "ellipsis",
  deprioritized: "arrow.down",
  agents: "clock",
  more: "ellipsis",
  reports: "doc.text",
  snoozed: "moon",
  others: "person",
  history: "clock.arrow.circlepath",
};

const ServerOff = withUniwind(IconServerOff);
/** Everything bots need the user for, in one list. Its host brings the bar and the search. */
export function InboxList(props: InboxListProps) {
  const place = useAtomValue(inboxPlaceAtom);
  const [first] = useState(place);
  // Another place is another list: from the top, with its own folds.
  return (
    <InboxOneKind value={!isForkInboxMixed(place)}>
      <InboxListAt
        key={place}
        {...props}
        {...(place === first ? {} : { initialScrollOffset: 0 })}
      />
    </InboxOneKind>
  );
}

interface InboxListProps {
  readonly search: string;
  /** Its host has no room for them in a bar. */
  readonly tools?: boolean;
  readonly topInset: number;
  readonly bottomInset: number;
  readonly initialScrollOffset?: number;
  readonly onScrollOffset?: (offset: number) => void;
  /** A request or an update, by its id. */
  readonly onOpen: (id: string) => void;
  readonly onOpenReport: (reportId: string) => void;
  readonly onShowInChat: (entry: ForkInboxEntry) => void;
  readonly onOpenThread: (update: ForkInboxUpdateEntry) => void;
  readonly onHistory: () => void;
}

function InboxListAt(props: InboxListProps) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const formatTime = useInboxTime();
  const { width } = useWindowDimensions();
  const { colors } = useControlTheme();
  const whole = useForkInbox();
  const bots = useInboxBots();
  const kinds = useInboxKinds();
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [snoozing, setSnoozing] = useState<ForkInboxEntry | null>(null);
  const openSwipeable = useRef<SwipeableMethods | null>(null);
  const openOneSwipeable = (methods: SwipeableMethods) => {
    if (openSwipeable.current !== methods) openSwipeable.current?.close();
    openSwipeable.current = methods;
  };
  const { swipeEnabled, scrollGateHandlers } = useSwipeableScrollGate({
    onScroll: (event) => props.onScrollOffset?.(Math.max(0, event.nativeEvent.contentOffset.y)),
    onScrollBeginDrag: () => openSwipeable.current?.close(),
  });
  const retryNow = useAtomCommand(environmentCatalog.retryNow, "environment retry");

  const { nowMs } = whole;
  const moment = useInboxMoment(nowMs);
  const { layout } = useAdaptiveWorkspaceLayout();
  const reading = useAtomValue(inboxReadingAtom);
  const selected = layout.usesSplitView ? reading?.id : undefined;
  const search = props.search.trim();
  const standing = forkInboxStanding(whole);
  const { place, here, inbox, placed, places, filters, arranged } = useArrangedInbox(whole, search);
  const [openFoot, setOpenFoot] = useState<ReadonlySet<ForkInboxFoot>>(
    // That page is about what there is to read, so all of it starts unfolded.
    new Set(place === "updates" ? ["quiet", "more", "reports"] : []),
  );
  const { group } = arranged;
  useInboxLastMessages(group === "turn", here.open);
  const reports = inbox.briefings.filter(
    (briefing) =>
      search === "" ||
      matchesForkInboxBriefing(briefing, bots.name(forkInboxBotKey(briefing)), search),
  );
  const rows = forkInboxPhoneRows(inbox, {
    arranged,
    reports,
    placed,
    searching: search !== "",
    unfolded,
    open: openFoot,
  });
  const toggle = <T extends string>(
    set: (update: (current: ReadonlySet<T>) => ReadonlySet<T>) => void,
    id: T,
  ) =>
    set((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const footLabels: Record<ForkInboxFoot, string> = {
    quiet: gt`Quiet updates`,
    allQuiet: gt`Show fewer`,
    deprioritized: gt`Deprioritized`,
    agents: gt`Waiting on agents`,
    more: gt({ context: "the rest of the inbox" })`More`,
    reports: gt`Reports`,
    snoozed: gt({ context: "sidebar section" })`Snoozed`,
    others: gt`Waiting on others`,
    history: gt`History`,
  };
  const groupLabel = (key: string) => {
    if (key === FORK_GOOD_TO_KNOW) return gt`Good to know`;
    if (group === "kind") return kinds(key);
    if (group === "bot") return bots.name(key);
    if (group === "project") return places.label({ level: "project", key });
    if (group === "turn" || group === "topic") return forkInboxMessageGroupLabel(key, group, m);
    return key === "today" ? gt`Today` : key === "week" ? gt`This week` : gt`Whenever`;
  };

  const groupIcon = (key: string) => {
    if (key === FORK_GOOD_TO_KNOW) return null;
    if (group === "kind") return <InboxKindIcon of={{ category: key }} size={14} />;
    return group === "bot" || group === "project" ? (
      <InboxFilterIcon filter={{ level: group, key }} places={places} bots={bots} size={15} />
    ) : null;
  };

  /** Only the time says it for today. */
  const reachedAt = (at: number) => {
    const iso = new Date(at).toISOString();
    return new Date(at).toDateString() === new Date(nowMs).toDateString()
      ? formatTime(iso)
      : forkInboxStamp(iso, { nowMs, locale, formatTime, m });
  };

  const listKey = JSON.stringify([filters, arranged.group, search, arranged.groups.length > 0]);
  const [firstKey] = useState(listKey);

  const renderRow = (line: ForkInboxPhoneRow) => {
    switch (line.type) {
      case "group":
        return (
          <InboxHeading
            label={groupLabel(line.key)}
            count={line.count}
            icon={groupIcon(line.key)}
            nested={line.depth === 1}
          />
        );
      case "fold":
        return (
          <InboxFold
            label={
              line.open
                ? gt`Show fewer from ${{ bot: bots.name(line.bot) }}`
                : gt`${{ count: line.count }} more from ${{ bot: bots.name(line.bot) }}`
            }
            open={line.open}
            onPress={() => toggle(setUnfolded, line.id)}
          />
        );
      case "entry":
        return (
          <InboxEntryRow
            entry={line.entry}
            bots={bots}
            working={inbox.bots.includes(line.entry)}
            selected={line.id === selected}
            nowMs={nowMs}
            width={width}
            backgroundColor={colors["--color-screen"]}
            onOpen={(entry) => props.onOpen(forkInboxEntryId(entry))}
            onShowInChat={props.onShowInChat}
            onCustomSnooze={setSnoozing}
            onSwipeableWillOpen={openOneSwipeable}
          />
        );
      case "machine":
        return (
          <View className="mb-1 border-b border-border pb-1.5">
            <InboxLine
              icon={<ServerOff size={18} colorClassName="accent-icon-muted" />}
              title={gt`Could not reach ${{ machines: line.machine.names }}`}
              subtitle={
                line.machine.reachedAt === undefined
                  ? ""
                  : gt`Last reached ${{
                      time: reachedAt(line.machine.reachedAt),
                    }}`
              }
              trailing={
                <InboxPill
                  label={gt`Try again`}
                  onPress={() => {
                    for (const environmentId of line.machine.environmentIds)
                      void retryNow(environmentId).then(() =>
                        inboxAtoms.refresh(appAtomRegistry, environmentId),
                      );
                  }}
                />
              }
            />
          </View>
        );
      case "update":
        return (
          <InboxUpdateRow
            update={line.update}
            bots={bots}
            when={moment(line.update.at)}
            beside={line.beside === true}
            named={group === "bot"}
            working={placed.waiting.includes(line.update)}
            selected={line.id === selected}
            backgroundColor={colors["--color-screen"]}
            onOpen={props.onOpen}
            onOpenThread={props.onOpenThread}
            onSwipeableWillOpen={openOneSwipeable}
          />
        );
      case "more":
        return (
          <AppText textRole="footnote" className="px-5 py-3 text-foreground-muted">
            {gt`${{ count: line.count }} more are not shown.`}
          </AppText>
        );
      case "report":
        return (
          <InboxReportRow
            icon={<InboxReportIcon />}
            title={line.briefing.report}
            takeaway={line.briefing.takeaway}
            bot={bots.name(forkInboxBotKey(line.briefing))}
            requests={forkInboxBriefingOpen(line.briefing, whole.open)}
            onPress={() => props.onOpenReport(line.id)}
          />
        );
      case "foot": {
        const { id, count, open } = line;
        if (id === "allQuiet")
          return (
            <InboxFold
              label={open ? footLabels.allQuiet : gt`${{ count: count ?? 0 }} more`}
              open={open}
              onPress={() => toggle(setOpenFoot, id)}
            />
          );
        return (
          <InboxFootRow
            icon={FOOT_ICONS[id]}
            label={footLabels[id]}
            count={count}
            {...(id === "history" ? {} : { open })}
            first={line.first === true}
            nested={line.nested === true}
            end={
              id === "quiet" && open && count ? (
                <InboxPill
                  label={gt`Got it, all ${{ count }}`}
                  onPress={() => inboxActions.acknowledge(placed.quiet, gt`${{ count }} updates`)}
                />
              ) : undefined
            }
            onPress={() => (id === "history" ? props.onHistory() : toggle(setOpenFoot, id))}
          />
        );
      }
    }
  };

  const isEmpty = !rows.some(
    ({ type }) => type === "entry" || type === "update" || type === "report",
  );
  const narrowed = search !== "" || filters.length > 0;
  const nothing =
    isEmpty && narrowed ? (
      <>
        <AppText className="text-foreground-muted">
          {filters.length > 0 ? gt`No requests match` : gt`No results`}
        </AppText>
        {filters.length > 0 ? (
          <Button size="compact" label={gt`Clear filters`} onPress={inboxView.unfilter} />
        ) : null}
      </>
    ) : place !== "inbox" && standing !== "loading" ? (
      isEmpty ? (
        <AppText className="text-foreground-muted">
          {gt`Nothing in ${{ place: forkInboxPlaceLabels(m)[place] }}`}
        </AppText>
      ) : null
    ) : whole.briefings.length > 0 ? null : standing === "loading" ? (
      <AppActivityIndicator
        colorClassName="accent-icon-muted"
        accessibilityLabel={gt`Loading inbox…`}
      />
    ) : standing === "clear" && openFoot.size === 0 ? (
      <>
        <SymbolView
          name="checkmark"
          size={26}
          weight="medium"
          tintColorClassName="accent-adaptive-emerald-600-400"
        />
        <AppText textRole="title" className="font-t3-medium">{gt`Inbox cleared`}</AppText>
      </>
    ) : null;

  return (
    <InboxLogos value={forkInboxShowsLogos(place, here.open)}>
      <View className="flex-1 bg-screen">
        <View style={{ paddingTop: props.topInset }}>
          {props.tools ? (
            <View className="px-4">
              <InboxListTools />
            </View>
          ) : null}
          <InboxListChips places={places} bots={bots} />
        </View>
        {rows.length === 0 ? null : (
          <SwipeableScrollGateProvider enabled={swipeEnabled}>
            <InboxRowsSwipe value={swipeEnabled}>
              <LegendList<ForkInboxPhoneRow>
                // A sticky heading that moves up without a scroll stays drawn where it was.
                key={listKey}
                data={rows}
                renderItem={({ item }) => renderRow(item)}
                keyExtractor={(line) => line.id}
                getItemType={(line) => line.type}
                estimatedItemSize={58}
                drawDistance={400}
                recycleItems
                extraData={[nowMs, unfolded, openFoot, inbox, selected, group]}
                stickyHeaderIndices={rows.flatMap((row, index) =>
                  row.type === "group" ? [index] : [],
                )}
                renderScrollComponent={Platform.OS === "ios" ? NativeScrollView : undefined}
                contentInsetAdjustmentBehavior="never"
                initialScrollOffset={listKey === firstKey ? props.initialScrollOffset : 0}
                contentContainerStyle={{ paddingBottom: props.bottomInset }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={Platform.OS !== "android"}
                style={{ flex: 1 }}
                {...scrollGateHandlers}
                scrollEventThrottle={16}
              />
            </InboxRowsSwipe>
          </SwipeableScrollGateProvider>
        )}
        {nothing ? (
          <View
            pointerEvents="box-none"
            className="absolute inset-x-0 items-center justify-center gap-3.5"
            style={{ top: props.topInset + 40, bottom: props.bottomInset }}
          >
            {nothing}
          </View>
        ) : null}
        <InboxListToast bottom={props.bottomInset} />
        <InboxPlaceSheet inbox={whole} />
        <InboxFilterSheet open={here.open} places={places} bots={bots} />
        {snoozing ? (
          <CustomSnoozeSheet
            onClose={() => setSnoozing(null)}
            onSnooze={(until) => void inboxActions.snoozeEntry(snoozing, until)}
          />
        ) : null}
      </View>
    </InboxLogos>
  );
}
