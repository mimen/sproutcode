import { useAtomValue } from "@effect/atom-react";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import { forkInboxVersionId } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxPhoneRow } from "@t3tools/client-runtime/state/fork-inbox-phone-stream";
import {
  createForkInboxSelection,
  forkInboxPickable,
  isForkInboxPicked,
  planForkInboxSelection,
} from "@t3tools/client-runtime/state/fork-inbox-selection";
import { forkInboxFailedLabel } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  resolveThreadListSnoozeMenuSelection,
  resolveThreadListSnoozePresets,
} from "@t3tools/client-runtime/state/thread-list";
import * as Haptics from "expo-haptics";
import { useGT, useMessages } from "gt-react-native";
import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import * as Dialog from "../../components/ui/Dialog";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { Menu } from "../../components/ui/Menu";
import { RowPressable } from "../../components/ui/RowPressable";
import { useHardwareBack } from "../../lib/backHandler";
import { MOBILE_SHAPE } from "../../lib/designTokens";
import { appAtomRegistry } from "../../state/atom-registry";
import { inboxActions, inboxSession } from "../../state/fork-inbox-list";
import { serverEnvironment } from "../../state/server";
import { CustomSnoozeSheet } from "../threads/CustomSnoozeSheet";

export const inboxSelection = createForkInboxSelection(appAtomRegistry);

/** Starts picking with one row, or with none. */
export function startInboxSelection(id?: string) {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  inboxSelection.start(id);
}

/** Set around the list in front, whose open rows can be picked. */
export const InboxPickable = createContext<ReadonlySet<string> | null>(null);

/** Whether a row can be picked now, and whether it is. */
export function useInboxPick(id: string) {
  const pickable = use(InboxPickable)?.has(id) === true;
  const inHand = useAtomValue(inboxSelection.atom, ({ active, picked, acted }) =>
    picked.has(id) ? "picked" : acted.has(id) ? "acted" : active ? "free" : null,
  );
  const failed = useAtomValue(inboxSession.stateAtom, ({ errors }) => errors.has(id));
  const picked = inHand === "picked" || (inHand === "acted" && failed);
  return {
    /** Its menu offers to start with it. */
    canStart: pickable,
    /** A tap picks it and opens nothing. */
    picking: pickable && inHand !== null && (inHand !== "acted" || failed),
    picked,
    toggle: () => {
      void Haptics.selectionAsync();
      inboxSelection.toggle(id, picked);
    },
  };
}

/** A row while several are being picked. Its circle stands where its icon was. */
export function InboxPickRow(props: {
  readonly label: string;
  readonly picked: boolean;
  readonly onPress: () => void;
  readonly children: (circle: ReactNode) => ReactNode;
}) {
  return (
    <RowPressable
      accessibilityRole="checkbox"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.picked }}
      className={props.picked ? "bg-primary/10" : "active:bg-subtle"}
      onPress={props.onPress}
    >
      {props.children(
        <SymbolView
          name={props.picked ? "checkmark.circle.fill" : "circle"}
          size={20}
          weight="medium"
          tintColorClassName={props.picked ? "accent-primary" : "accent-foreground-muted"}
        />,
      )}
    </RowPressable>
  );
}

function BarButton(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      className="min-h-[44px] flex-row items-center justify-center gap-1.5 rounded-full border border-secondary-border bg-secondary px-4 active:opacity-75"
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={15}
        weight="semibold"
        tintColorClassName="accent-secondary-foreground"
      />
      <AppText textRole="footnote" className="shrink font-t3-medium text-secondary-foreground">
        {props.label}
      </AppText>
    </Pressable>
  );
}

/** What is picked in the list, and what can be done to all of it. */
export function InboxSelectBar(props: {
  readonly rows: readonly ForkInboxPhoneRow[];
  readonly nowMs: number;
  readonly bottom: number;
  /** How much of the list it covers. */
  readonly onHeight: (height: number) => void;
}) {
  const { onHeight } = props;
  const gt = useGT();
  const m = useMessages();
  const pickable = use(InboxPickable);
  const selection = useAtomValue(inboxSelection.atom);
  const errors = useAtomValue(inboxSession.stateAtom, (state) => state.errors);
  const [snoozing, setSnoozing] = useState(false);
  const open = props.rows.flatMap((row) =>
    row.type === "entry" && pickable?.has(forkInboxVersionId(row.entry)) ? [row.entry] : [],
  );
  const updates = props.rows.flatMap((row) =>
    row.type === "update" && pickable?.has(forkInboxUpdateId(row.update)) ? [row.update] : [],
  );
  const { count, snooze, dismiss, gotIt, failed } = planForkInboxSelection(
    selection,
    errors,
    { open, updates },
    props.nowMs,
  );
  const shown = selection.active || failed > 0;
  const environmentId = snooze[0]?.environmentId ?? null;
  const settings = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.settings.snoozePresets,
  );
  useHardwareBack(shown, () => {
    inboxSelection.end();
    return true;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the list is as long as before once the bar has left
  useEffect(() => {
    if (!shown) onHeight(0);
  }, [shown, onHeight]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- what is picked belongs to this list and ends with it
  useEffect(() => inboxSelection.end, []);
  if (!shown) return null;

  const presets = snooze.length
    ? resolveThreadListSnoozePresets(
        { secondary: "snooze", now: new Date(props.nowMs).toISOString(), presets: settings },
        m,
      )
    : [];
  const ids = [...(pickable ?? [])];
  const all = ids.length > 0 && ids.every((id) => isForkInboxPicked(selection, errors, id));
  const putOff = (until: string) => {
    inboxSelection.act(snooze.map(forkInboxVersionId));
    inboxActions.snoozeTogether(snooze, until);
  };
  const onSnooze = (event: string) => {
    if (event === "snooze:custom") return setSnoozing(true);
    const picked = resolveThreadListSnoozeMenuSelection({
      event,
      displayedPresets: presets,
      now: new Date(),
      presets: settings,
      resolve: m,
    });
    if (picked._tag === "selected") putOff(picked.preset.snoozedUntil);
    else if (picked._tag === "expired")
      Dialog.alert(gt`Could not snooze it`, gt`That snooze time has passed. Choose another time.`);
  };
  // A count is on a button only where it leaves some of them out.
  const snoozeLabel =
    snooze.length < count
      ? gt`Snooze (${{ count: snooze.length }})`
      : gt({ context: "verb, snooze the thread" })`Snooze`;
  return (
    <>
      <View
        style={{ position: "absolute", left: 12, right: 12, bottom: props.bottom }}
        onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
      >
        <GlassSurface style={{ borderRadius: MOBILE_SHAPE.toast }}>
          <View className="gap-2 px-3 pb-3 pt-2">
            {failed > 0 ? (
              <AppText
                accessibilityLiveRegion="polite"
                textRole="footnote"
                className="px-2 pt-1 text-danger-foreground"
              >
                {forkInboxFailedLabel(failed, m)}
              </AppText>
            ) : null}
            <View className="flex-row items-center gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`End selection`}
                hitSlop={4}
                className="h-10 w-10 items-center justify-center rounded-full active:bg-subtle"
                onPress={inboxSelection.end}
              >
                <SymbolView
                  name="xmark"
                  size={16}
                  weight="semibold"
                  tintColorClassName="accent-icon"
                />
              </Pressable>
              <AppText
                accessibilityLiveRegion="polite"
                textRole="footnote"
                className="min-w-0 flex-1 font-t3-semibold tabular-nums"
              >
                {gt`${{ count }} selected`}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Select all`}
                accessibilityState={{ disabled: all }}
                disabled={all}
                hitSlop={4}
                className="min-h-10 shrink justify-center rounded-full px-2.5 active:bg-subtle"
                style={{ opacity: all ? 0.45 : 1 }}
                onPress={() => inboxSelection.all(ids)}
              >
                <AppText textRole="footnote" className="font-t3-medium text-primary-text">
                  {gt`Select all`}
                </AppText>
              </Pressable>
            </View>
            {count > 0 ? (
              <View className="flex-row flex-wrap items-center gap-2">
                {snooze.length > 0 ? (
                  <Menu
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel={snoozeLabel}
                    actions={[
                      ...presets.map((preset) => ({
                        id: `snooze:${preset.id}`,
                        title: preset.label,
                        subtitle: preset.whenLabel,
                      })),
                      {
                        id: "snooze:custom",
                        title: gt({ context: "custom snooze time" })`Custom…`,
                      },
                    ]}
                    onPressAction={({ nativeEvent }) => onSnooze(nativeEvent.event)}
                  >
                    <BarButton icon="clock" label={snoozeLabel} />
                  </Menu>
                ) : null}
                {dismiss.length > 0 ? (
                  <BarButton
                    icon="xmark"
                    label={
                      dismiss.length < count
                        ? gt`Dismiss (${{ count: dismiss.length }})`
                        : gt`Dismiss`
                    }
                    onPress={() => {
                      inboxSelection.act(dismiss.map(forkInboxVersionId));
                      inboxActions.dismissTogether(dismiss);
                    }}
                  />
                ) : null}
                {gotIt.length > 0 ? (
                  <BarButton
                    icon="checkmark"
                    label={
                      gotIt.length < count ? gt`Got it (${{ count: gotIt.length }})` : gt`Got it`
                    }
                    onPress={() => {
                      inboxSelection.act(gotIt.map(forkInboxUpdateId));
                      inboxActions.acknowledgeTogether(gotIt);
                    }}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        </GlassSurface>
      </View>
      {snoozing ? (
        <CustomSnoozeSheet
          onClose={() => setSnoozing(false)}
          onSnooze={(until) => {
            setSnoozing(false);
            putOff(until);
          }}
        />
      ) : null}
    </>
  );
}

/** The rows of the list itself. Those folded away under it are not picked with the rest. */
export function inboxPickableRows(rows: readonly ForkInboxPhoneRow[]): ReadonlySet<string> {
  const end = rows.findIndex(({ type }) => type === "foot");
  return new Set(forkInboxPickable(end < 0 ? rows : rows.slice(0, end)));
}
