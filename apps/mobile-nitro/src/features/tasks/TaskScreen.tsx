import { useAtomValue } from "@effect/atom-react";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkTaskEndedLabel,
  forkTaskMinutesLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import {
  filterForkTasks,
  type ForkTaskEntry,
  forkTaskKey,
  forkTaskNeighbors,
} from "@t3tools/client-runtime/state/fork-tasks";
import type { ForkTaskAction } from "@t3tools/contracts/forkTasks";
import { msg } from "gt-i18n";
import { useRoute } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";
import { type ReactNode, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { useForkBot } from "../../state/forkBots.ts";
import { useInboxBots, useInboxPlaces } from "../../state/forkInboxList.ts";
import {
  actOnTask,
  offerTaskUndo,
  taskDrafts,
  taskFiltersAtom,
  undoTask,
  useCanActOnTasks,
  useForkTasks,
} from "../../state/forkTasks.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { useThreadListNow } from "../../state/threadList.ts";
import { environmentThreadShells } from "../../state/threads.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { dismissKeyboard } from "../../ui/uikit.ts";
import { ForkBotIcon } from "../home/ForkBotIcon.tsx";
import { InboxNote, InboxPage } from "../inbox/InboxPage.tsx";
import { useInboxNavigation } from "../inbox/useInboxNavigation.ts";
import { TaskAnswerField } from "./TaskFields.tsx";
import { TaskFoot, TaskFootFrame } from "./TaskFoot.tsx";
import { TaskNeeds } from "./TaskNeeds.tsx";

const NO_THREADS = [] as const;
type PageActions = NonNullable<Parameters<typeof InboxPage>[0]["actions"]>;

/** fork: tasks. One task on a page of its own. */
export function TaskScreen() {
  const m = useMessages();
  const { environmentId, taskId } = useRoute().params as DetailRoutes["ForkTask"];
  const key = forkTaskKey({ environmentId, id: taskId });
  const { navigation } = useInboxNavigation();
  const { open, recent, reach } = useForkTasks();
  const places = useInboxPlaces();
  const filters = useAtomValue(taskFiltersAtom);
  const isThis = (task: ForkTaskEntry) => forkTaskKey(task) === key;
  const live = open.find(isThis);
  // It stays readable once it left the list by someone else's hand.
  const [seen, setSeen] = useState<ForkTaskEntry | null>(null);
  if (live && live !== seen) setSeen(live);
  const ended = recent.find(isThis);
  const task = live ?? ended ?? (seen && isThis(seen) ? seen : null);
  const unreached = reach.unreached.find((machine) => machine.environmentId === environmentId);
  if (!task)
    return (
      <InboxPage bot={m(msg("Tasks"))} kind="" title="">
        {reach.pending ? (
          <ActivityIndicator />
        ) : (
          <InboxNote>
            {unreached
              ? m(msg`Could not reach ${{ machines: unreached.label }}`)
              : m(msg("This is no longer open."))}
          </InboxNote>
        )}
      </InboxPage>
    );
  const around = forkTaskNeighbors(filterForkTasks(open, places, filters), key);
  const step = (id: string, title: string, icon: string, to: ForkTaskEntry | null) =>
    to
      ? [
          {
            id,
            title,
            icon,
            onPress: () => {
              dismissKeyboard();
              navigation.setParams({ environmentId: to.environmentId, taskId: to.id });
            },
          },
        ]
      : [];
  return (
    <TaskPage
      key={key}
      task={task}
      unreached={unreached?.label}
      standing={live ? "open" : ended ? "ended" : "gone"}
      actions={[
        ...step("previous", m(msg("Previous task")), "chevron.up", around.previous),
        ...step("next", m(msg("Next task")), "chevron.down", around.next),
      ]}
      onEnded={() => navigation.goBack()}
    />
  );
}

function TaskPage(props: {
  readonly task: ForkTaskEntry;
  readonly standing: "open" | "ended" | "gone";
  /** The name of its machine, once that gave no answer. */
  readonly unreached: string | undefined;
  readonly actions: PageActions;
  readonly onEnded: () => void;
}) {
  const { task, standing } = props;
  const m = useMessages();
  const theme = useTheme();
  const key = forkTaskKey(task);
  const nowMs = Date.parse(useThreadListNow(NO_THREADS));
  const bot = useInboxBots().name(forkInboxBotKey(task));
  const canAct = useCanActOnTasks(task.environmentId) && !task.offline;
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const act = async (action: ForkTaskAction) => {
    if (busy) return;
    dismissKeyboard();
    setBusy(true);
    setFailure(null);
    const acted = await actOnTask(task, action);
    if ("failure" in acted) {
      setBusy(false);
      setFailure(acted.failure);
      return;
    }
    appAtomRegistry.update(taskDrafts.draftsAtom, (drafts) => taskDrafts.clear(drafts, key));
    offerTaskUndo(acted.task);
    props.onEnded();
  };
  const undo = async () => {
    setBusy(true);
    await undoTask(task);
    setBusy(false);
  };
  // While an action is on its way, the list can already be without the task.
  const closed = standing !== "open" && !busy;
  const notice = closed
    ? standing === "ended"
      ? m(msg("This task is already closed."))
      : m(msg("This is no longer open."))
    : task.offline
      ? props.unreached
        ? m(msg`Could not reach ${{ machines: props.unreached }}`)
        : m(msg("Connecting…"))
      : task.state === "preparing"
        ? m(msg("Still being prepared"))
        : null;
  const disabled = !canAct || busy;
  return (
    <InboxPage
      bot={m(msg("Tasks"))}
      kind=""
      title={task.title}
      actions={props.actions}
      facts={<TaskOrigin task={task} bot={bot} />}
      reply={
        !closed ? (
          <TaskFoot
            task={task}
            bot={bot}
            disabled={disabled}
            busy={busy}
            failure={failure}
            onAct={(action) => void act(action)}
          />
        ) : standing === "ended" ? (
          <TaskFootFrame>
            <View layout={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
              <Text fontSize={16} color={theme.foreground} layout={{ flex: 1 }}>
                {forkTaskEndedLabel(task.state, m)}
              </Text>
              {canAct ? (
                <Button compact label={m(msg("Undo"))} onPress={() => void undo()} />
              ) : null}
            </View>
          </TaskFootFrame>
        ) : null
      }
    >
      {notice ? <InboxNote key="notice">{notice}</InboxNote> : null}
      <Part key="did" label={m(msg("Already done"))}>
        {task.did.map((step, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- two steps can read the same
          <View key={index} layout={{ flexDirection: "row", gap: 8 }}>
            <View layout={{ height: 22, justifyContent: "center" }}>
              <Icon name="checkmark" size={14} color={theme.done} />
            </View>
            <View layout={{ flex: 1 }}>
              <Words>{step}</Words>
            </View>
          </View>
        ))}
      </Part>
      <Part key="stopped" label={m(msg({ context: "what kept a bot from finishing" })`Stopped by`)}>
        <Words>{task.stopped}</Words>
      </Part>
      <Part key="part" label={m(msg({ context: "what is left for the user" })`Your part`)}>
        <Words strong>{task.part}</Words>
      </Part>
      <Part key="done-when" label={m(msg("Done when"))}>
        <Words>{task.doneWhen}</Words>
      </Part>
      <TaskNeeds key="needs" task={task} nowMs={nowMs} />
      {task.questions?.map((question) => (
        <View key={`question:${question}`} layout={{ gap: 6 }}>
          <Words>{question}</Words>
          <TaskAnswerField
            taskKey={key}
            question={question}
            placeholder={m(msg("Answer"))}
            disabled={busy || closed}
          />
        </View>
      ))}
    </InboxPage>
  );
}

/** How long it takes, and the bot it came from, which opens its thread. */
function TaskOrigin({ task, bot }: { readonly task: ForkTaskEntry; readonly bot: string }) {
  const m = useMessages();
  const theme = useTheme();
  const { openThread } = useInboxNavigation();
  const { environmentId, threadId } = task;
  const brief = useForkBot(environmentId, task.botId);
  // A task outlives its thread.
  const thread = useAtomValue(environmentThreadShells.threadShellAtom({ environmentId, threadId }));
  const from = (
    <>
      <ForkBotIcon bot={brief} size={15} />
      <Text
        fontSize={16}
        lineHeight={22}
        color={theme.foreground}
        numberOfLines={0}
        layout={{ flexShrink: 1 }}
      >
        {bot}
      </Text>
    </>
  );
  const row = { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 } as const;
  return (
    <View
      layout={{ flexDirection: "row", flexWrap: "wrap", columnGap: 32, rowGap: 8, paddingTop: 8 }}
    >
      <Part label={m(msg({ context: "how long a task takes" })`Length`)}>
        <View layout={row}>
          <Icon name="clock" size={15} color={theme.iconMuted} />
          <Words>{forkTaskMinutesLabel(task.minutes, m)}</Words>
        </View>
      </Part>
      <Part label={m(msg({ context: "the bot a task came from" })`From`)}>
        {thread ? (
          <Pressable layout={row} onPress={() => openThread({ environmentId, threadId })}>
            {from}
            <Icon name="arrow.up.right" size={12} color={theme.iconMuted} />
          </Pressable>
        ) : (
          <View layout={row}>{from}</View>
        )}
      </Part>
    </View>
  );
}

function Part(props: { readonly label: string; readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <View layout={{ gap: 4, flexShrink: 1 }}>
      <Text fontSize={14} lineHeight={20} color={theme.muted}>
        {props.label}
      </Text>
      {props.children}
    </View>
  );
}

function Words(props: { readonly children: string; readonly strong?: boolean }) {
  const theme = useTheme();
  return (
    <Text
      fontSize={16}
      lineHeight={22}
      color={theme.foreground}
      numberOfLines={0}
      {...(props.strong ? { fontWeight: "medium" as const } : {})}
    >
      {props.children}
    </Text>
  );
}
