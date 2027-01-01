import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  type ForkInboxFolderId,
  forkInboxFolderOf,
  forkInboxFolders,
  type ForkInboxPlace,
  forkInboxPlaceLabels,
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
import { useNowMinuteMs } from "../../lib/clock";
import { cn } from "../../lib/cn";
import { appAtomRegistry } from "../../state/atom-registry";
import type { ForkInbox } from "../../state/fork-inbox-list";
import { inboxPlaceAtom, inboxPlaceSheetAtom, inboxView } from "../../state/fork-inbox-view";
import { useForkTaskPlan } from "../../state/fork-task-plan";
import { useForkTasks } from "../../state/fork-tasks";
import { FORK_TASK_KIND_ICONS } from "../tasks/ForkTaskRow";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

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
  const byKind = forkTaskFolder(awake, groups, nowMs, undefined);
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
        {forkInboxFolders(inbox, current).map(({ id, today, parts }) => (
          <FolderRows
            key={id}
            open={unfolded.has(id)}
            onTurn={() => turn(id)}
            folder={{
              id,
              icon: <InboxPlaceIcon place={id} />,
              label: labels[id],
              today,
              current: current === id,
              onPress: choose(id),
            }}
            parts={parts.map((part) => ({
              id: part.id,
              icon: <InboxPlaceIcon place={part.id} />,
              label: labels[part.id],
              today: part.today,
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
            today: byKind.today,
            current: false,
            onPress: openTasks(),
          }}
          parts={byKind.parts.map(({ kind, today }) => ({
            id: kind,
            icon: (
              <TaskIcon name={ofForkTaskKind(FORK_TASK_KIND_ICONS, kind, "checkmark.square")} />
            ),
            label: forkTaskKindLabel(kind, m),
            today,
            current: false,
            onPress: openTasks(kind),
          }))}
        />
      </SheetScrollView>
    </Sheet>
  );
}

const TaskIcon = ({ name }: { readonly name: AppSymbolName }) => (
  <SymbolView name={name} size={19} weight="medium" tintColorClassName="accent-icon" />
);

interface Row {
  readonly id: string;
  readonly icon: ReactNode;
  readonly label: string;
  readonly today: number;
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
        <PlaceRow row={folder} />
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
      {open
        ? parts.map((part, index) => (
            <View
              key={part.id}
              className={cn("flex-row items-center pr-14", part.current && "bg-primary/10")}
            >
              <PlaceRow row={part} branch={index === parts.length - 1 ? "last" : "middle"} />
            </View>
          ))
        : null}
    </View>
  );
}

function PlaceRow(props: {
  readonly row: Row;
  /** It is in the folder above, tied to it by a line. */
  readonly branch?: "middle" | "last";
}) {
  const gt = useGT();
  const { row, branch } = props;
  const due = row.today > 0 ? gt`${{ count: row.today }} today` : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={due ? `${row.label}, ${due}` : row.label}
      accessibilityState={{ selected: row.current }}
      className={cn(
        "min-h-12 min-w-0 flex-1 flex-row items-center gap-3 py-2 active:bg-subtle",
        branch ? "pl-14" : "pl-5",
      )}
      onPress={row.onPress}
    >
      {branch ? (
        <>
          {branch === "middle" ? (
            <View
              pointerEvents="none"
              className="absolute inset-y-0 left-[29px] border-l border-foreground/20"
            />
          ) : null}
          <View
            pointerEvents="none"
            className="absolute left-[29px] top-0 h-1/2 w-4 rounded-bl-lg border-b border-l border-foreground/20"
          />
        </>
      ) : null}
      <View className="w-5 items-center">{row.icon}</View>
      <AppText textRole="body" numberOfLines={1} className="min-w-0 flex-1">
        {row.label}
      </AppText>
      {due ? (
        <AppText textRole="footnote" className="tabular-nums text-danger-foreground">
          {due}
        </AppText>
      ) : null}
    </Pressable>
  );
}
