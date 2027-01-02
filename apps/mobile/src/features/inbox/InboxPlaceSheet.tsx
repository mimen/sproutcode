import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  type ForkInboxFolderId,
  forkInboxFolderOf,
  forkInboxFolders,
  type ForkInboxPlace,
  forkInboxPlaceLabels,
  forkTaskKindColor,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { forkTaskFolder } from "@t3tools/client-runtime/state/fork-task-folder";
import { forkTaskKindLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { ofForkTaskKind, splitForkTasks } from "@t3tools/client-runtime/state/fork-tasks";
import { useGT, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { useNowMinuteMs } from "../../lib/clock";
import { cn } from "../../lib/cn";
import { appAtomRegistry } from "../../state/atom-registry";
import type { ForkInbox } from "../../state/fork-inbox-list";
import { inboxPlaceAtom, inboxPlaceSheetAtom, inboxView } from "../../state/fork-inbox-view";
import { useForkTaskPlan } from "../../state/fork-task-plan";
import { useForkTasks } from "../../state/fork-tasks";
import { FORK_TASK_KIND_ICONS } from "../tasks/ForkTaskRow";
import { FORK_RAIL_WIDTH, ForkRail } from "./ForkRail";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

/** In points, as the line between them has to meet the middle of the icons. */
const INSET = 18;
const ICON = 20;
const ICON_MIDDLE = INSET + ICON / 2;
const PART_INSET = 12;

const close = () => appAtomRegistry.set(inboxPlaceSheetAtom, false);

/** The folders of the Inbox with their parts, as the sidebar has them on a computer. */
export function InboxPlaceSheet(props: { readonly inbox: ForkInbox }) {
  return useAtomValue(inboxPlaceSheetAtom) ? <Places {...props} /> : null;
}

type Folder = ForkInboxFolderId | "tasks";

function Places({ inbox }: { readonly inbox: ForkInbox }) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const labels = forkInboxPlaceLabels(m);
  const current = useAtomValue(inboxPlaceAtom);
  const tasks = useForkTasks().open;
  const nowMs = useNowMinuteMs();
  const { awake } = splitForkTasks(tasks, nowMs);
  const { groups } = useForkTaskPlan(awake);
  const byKind = forkTaskFolder(awake, groups, undefined);
  const [unfolded, setUnfolded] = useState<ReadonlySet<Folder>>(
    new Set([forkInboxFolderOf(current)]),
  );
  const turn = (id: Folder) =>
    setUnfolded((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const choose = (place: ForkInboxPlace) => () => {
    inboxView.place(place);
    close();
  };
  /** Tasks have a page of their own, which opens over the Inbox. */
  const openTasks = (kind?: string) => () => {
    close();
    navigation.navigate("ForkTasks", kind === undefined ? undefined : { kind });
  };
  return (
    <Sheet title={gt`Inbox`} onClose={close}>
      <SheetScrollView>
        {forkInboxFolders(inbox, current).map(({ id, count, parts }) => (
          <FolderRows
            key={id}
            open={unfolded.has(id)}
            onTurn={() => turn(id)}
            folder={{
              id,
              icon: <InboxPlaceIcon place={id} />,
              label: labels[id],
              count,
              current: current === id,
              onPress: choose(id),
            }}
            parts={parts.map((part) => ({
              id: part.id,
              icon: <InboxPlaceIcon colored place={part.id} />,
              label: labels[part.id],
              count: part.count,
              current: current === part.id,
              onPress: choose(part.id),
            }))}
          />
        ))}
        <FolderRows
          open={unfolded.has("tasks")}
          onTurn={() => turn("tasks")}
          folder={{
            id: "tasks",
            icon: <TaskIcon name="checkmark.square" />,
            label: gt`Tasks`,
            count: byKind.count,
            current: false,
            onPress: openTasks(),
          }}
          parts={byKind.parts.map(({ kind, count }) => ({
            id: kind,
            icon: (
              <TaskIcon
                kind={kind}
                name={ofForkTaskKind(FORK_TASK_KIND_ICONS, kind, "checkmark.square")}
              />
            ),
            label: forkTaskKindLabel(kind, m),
            count,
            current: false,
            onPress: openTasks(kind),
          }))}
        />
      </SheetScrollView>
    </Sheet>
  );
}

function TaskIcon({ name, kind }: { readonly name: AppSymbolName; readonly kind?: string }) {
  const { colors, colorScheme } = useControlTheme();
  const color =
    kind === undefined
      ? colors["--color-icon"]
      : forkTaskKindColor(kind)[colorScheme === "dark" ? 1 : 0];
  return <SymbolView name={name} size={19} weight="medium" tintColor={color} />;
}

interface Row {
  readonly id: string;
  readonly icon: ReactNode;
  readonly label: string;
  readonly count: number;
  readonly current: boolean;
  readonly onPress: () => void;
}

/** A folder with its arrow, and its parts on a line under it. */
function FolderRows(props: {
  readonly folder: Row;
  readonly parts: readonly Row[];
  readonly open: boolean;
  readonly onTurn: () => void;
}) {
  const gt = useGT();
  const { folder, parts, open } = props;
  return (
    <View>
      <View className={cn("flex-row items-center", folder.current && "bg-primary/10")}>
        {/* An open folder leaves the count to its parts. */}
        <PlaceRow row={open && parts.length > 0 ? { ...folder, count: 0 } : folder} />
        {parts.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              open ? gt`Collapse ${{ name: folder.label }}` : gt`Expand ${{ name: folder.label }}`
            }
            accessibilityState={{ expanded: open }}
            className="min-h-12 w-14 items-center justify-center active:opacity-60"
            onPress={props.onTurn}
          >
            <SymbolView
              name={open ? "chevron.down" : "chevron.right"}
              size={13}
              weight="semibold"
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        ) : (
          <View className="w-14" />
        )}
      </View>
      {open && parts.length > 0 ? (
        <View>
          {parts.map((part) => (
            <View key={part.id} style={{ paddingLeft: ICON_MIDDLE + FORK_RAIL_WIDTH }}>
              <View className={cn("flex-row items-center pr-14", part.current && "bg-primary/10")}>
                <PlaceRow row={part} part />
              </View>
            </View>
          ))}
          <ForkRail rows={parts.length} left={ICON_MIDDLE} />
        </View>
      ) : null}
    </View>
  );
}

function PlaceRow({ row, part = false }: { readonly row: Row; readonly part?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={row.count > 0 ? `${row.label}, ${row.count}` : row.label}
      accessibilityState={{ selected: row.current }}
      className="min-h-12 min-w-0 flex-1 flex-row items-center gap-3 py-2 active:bg-subtle"
      style={{ paddingLeft: part ? PART_INSET : INSET }}
      onPress={row.onPress}
    >
      <View className="items-center" style={{ width: ICON }}>
        {row.icon}
      </View>
      {/* At the largest text a long name gets smaller. Most are one word, which has no place to break. */}
      <AppText
        textRole="body"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.5}
        className="min-w-0 flex-1"
      >
        {row.label}
      </AppText>
      <PlaceCount count={row.count} />
    </Pressable>
  );
}

/** How many are in it, in the web sidebar's pill. */
const PlaceCount = ({ count }: { readonly count: number }) =>
  count === 0 ? null : (
    <View className="min-w-5 items-center rounded bg-subtle-strong px-1.5 py-0.5">
      <AppText textRole="caption" className="font-t3-medium text-foreground-muted tabular-nums">
        {String(count)}
      </AppText>
    </View>
  );
