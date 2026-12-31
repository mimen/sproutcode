import { useAtom } from "@effect/atom-react";
import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkTaskEndedLabel,
  forkTaskKindLabel,
  forkTaskMinutesLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import {
  arrangeForkTasks,
  filterForkTasks,
  type ForkTaskEntry,
  forkTaskKey,
  isForkTaskFiltered,
  NO_FORK_TASK_FILTERS,
} from "@t3tools/client-runtime/state/fork-tasks";
import { msg } from "gt-i18n";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";
import { type ReactNode, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { type InboxBots, useInboxBots, useInboxPlaces } from "../../state/forkInboxList.ts";
import { useForkBot } from "../../state/forkBots.ts";
import {
  taskFiltersAtom,
  undoTask,
  useCanActOnTasks,
  useForkTasks,
} from "../../state/forkTasks.ts";
import { useThreadListNow } from "../../state/threadList.ts";
import { ActivityIndicator } from "../../ui/ActivityIndicator.tsx";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { Button, RowButton } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ForkBotIcon } from "../home/ForkBotIcon.tsx";
import { InboxCard } from "../inbox/InboxCard.tsx";
import { InboxMachineLine } from "../inbox/InboxMachineLine.tsx";
import { useThreadContentInsets } from "../thread/embedWidth.ts";
import {
  TASK_KIND_ICONS,
  TaskDeadline,
  TaskFact,
  taskSubject,
  useTaskDeadline,
} from "./TaskFacts.tsx";
import { TaskFilters } from "./TaskFilters.tsx";

const NO_THREADS = [] as const;

/** fork: tasks. The part of their work that bots need a person for, by how it is done. */
export function TasksScreen() {
  const m = useMessages();
  const theme = useTheme();
  const sides = useThreadContentInsets();
  const bottom = useListBottomPadding(16);
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const nowMs = Date.parse(useThreadListNow(NO_THREADS));
  const { open, recent, reach, loading } = useForkTasks();
  const places = useInboxPlaces();
  const bots = useInboxBots();
  const [filters, setFilters] = useAtom(taskFiltersAtom);
  const filtered = isForkTaskFiltered(filters);
  const shown = filterForkTasks(open, places, filters);
  const { unreached } = reach;
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar
        title={{ text: shown.length ? `${m(msg("Tasks"))} ${shown.length}` : m(msg("Tasks")) }}
      />
      <View layout={{ flex: 1, paddingLeft: sides.left, paddingRight: sides.right }}>
        <ScrollPage
          safeArea={false}
          background={theme.screen}
          paddingTop={4}
          paddingBottom={bottom}
        >
          {open.length > 0 || filtered ? (
            <View key="filters" layout={{ paddingBottom: 10 }}>
              <TaskFilters tasks={open} places={places} />
            </View>
          ) : null}
          {unreached.length > 0 ? (
            <InboxMachineLine
              key="machines"
              nowMs={nowMs}
              machine={{
                names: [...new Set(unreached.map(({ label }) => label))].join(", "),
                environmentIds: unreached.map(({ environmentId }) => environmentId),
              }}
            />
          ) : null}
          {loading ? (
            <Middle key="loading">
              <ActivityIndicator />
            </Middle>
          ) : shown.length > 0 ? null : filtered ? (
            <Middle key="no-match">
              <Text fontSize={16} color={theme.muted} textAlign="center">
                {m(msg("No tasks match these filters"))}
              </Text>
              <View layout={{ flexDirection: "row", justifyContent: "center" }}>
                <Button
                  compact
                  label={m(msg("Clear filters"))}
                  onPress={() => setFilters(NO_FORK_TASK_FILTERS)}
                />
              </View>
            </Middle>
          ) : unreached.length > 0 ? null : (
            // A machine out of reach may still have some.
            <Middle key="none">
              <Text fontSize={20} fontWeight="medium" color={theme.foreground} textAlign="center">
                {m(msg("No tasks"))}
              </Text>
              <Text fontSize={14} lineHeight={20} color={theme.muted} textAlign="center">
                {m(msg("Bots put work here that only you can do."))}
              </Text>
            </Middle>
          )}
          {arrangeForkTasks(shown).map(({ kind, tasks }) =>
            tasks.length === 0 ? null : (
              <Section
                key={kind}
                icon={TASK_KIND_ICONS[kind]}
                title={forkTaskKindLabel(kind, m)}
                count={tasks.length}
              >
                {tasks.map((task, index) => (
                  <TaskRow
                    key={forkTaskKey(task)}
                    task={task}
                    bots={bots}
                    nowMs={nowMs}
                    divided={index > 0}
                    onOpen={() =>
                      navigation.push("ForkTask", {
                        environmentId: task.environmentId,
                        taskId: task.id,
                      })
                    }
                  />
                ))}
              </Section>
            ),
          )}
          {recent.length > 0 ? (
            <Section key="recent" title={m(msg("Recently finished"))}>
              {recent.map((task, index) => (
                <RecentRow key={forkTaskKey(task)} task={task} divided={index > 0} />
              ))}
            </Section>
          ) : null}
        </ScrollPage>
      </View>
    </View>
  );
}

function Middle({ children }: { readonly children: ReactNode }) {
  return (
    <View layout={{ gap: 12, paddingTop: 96, paddingBottom: 48, paddingHorizontal: 32 }}>
      {children}
    </View>
  );
}

function Section(props: {
  readonly icon?: string;
  readonly title: string;
  readonly count?: number;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View layout={{ gap: 10, paddingHorizontal: 16, paddingBottom: 28 }}>
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 }}>
        {props.icon ? <Icon name={props.icon} size={16} color={theme.icon} /> : null}
        <Text fontSize={16} fontWeight="medium" color={theme.foreground} layout={{ flex: 1 }}>
          {props.title}
        </Text>
        {props.count === undefined ? null : (
          <Text fontSize={14} color={theme.muted}>
            {String(props.count)}
          </Text>
        )}
      </View>
      <InboxCard>{props.children}</InboxCard>
    </View>
  );
}

function Divider() {
  return <View layout={{ height: 1 }} style={{ background: useTheme().border }} />;
}

function TaskRow(props: {
  readonly task: ForkTaskEntry;
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly divided: boolean;
  readonly onOpen: () => void;
}) {
  const { task, nowMs } = props;
  const m = useMessages();
  const theme = useTheme();
  const brief = useForkBot(task.environmentId, task.botId);
  const bot = props.bots.name(forkInboxBotKey(task));
  const subject = taskSubject(task);
  const preparing = task.state === "preparing" ? m(msg("Still being prepared")) : null;
  const minutes = forkTaskMinutesLabel(task.minutes, m);
  const deadlineOf = useTaskDeadline(nowMs);
  const deadline = task.deadline ? deadlineOf(task.deadline.date) : null;
  const due =
    deadline && (deadline.over ? deadline.label : m(msg`Due ${{ date: deadline.label }}`));
  return (
    <View>
      {props.divided ? <Divider /> : null}
      <View
        layout={{ gap: 2, paddingHorizontal: 14, paddingVertical: 12 }}
        style={{ opacity: preparing ? 0.6 : 1 }}
      >
        <View layout={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
          <Text
            fontSize={16}
            lineHeight={22}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={0}
            layout={{ flex: 1 }}
          >
            {task.title}
          </Text>
          <Text fontSize={14} lineHeight={22} color={theme.muted}>
            {minutes}
          </Text>
        </View>
        {preparing ? (
          <TaskFact icon={<Icon name="clock" size={14} color={theme.iconMuted} />}>
            {preparing}
          </TaskFact>
        ) : null}
        {subject ? (
          <TaskFact icon={<Icon name={subject.icon} size={14} color={theme.iconMuted} />}>
            {subject.name}
          </TaskFact>
        ) : null}
        <View
          layout={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            columnGap: 12,
          }}
        >
          <TaskFact icon={<ForkBotIcon bot={brief} size={14} />}>{bot}</TaskFact>
          {task.deadline ? <TaskDeadline day={task.deadline.date} nowMs={nowMs} /> : null}
        </View>
        <MenuOverlay
          items={[]}
          onSelect={() => {}}
          accessibilityTitle={[task.title, minutes, preparing, subject?.name, bot, due]
            .filter(Boolean)
            .join(", ")}
          onPress={props.onOpen}
        />
      </View>
    </View>
  );
}

function RecentRow({ task, divided }: { readonly task: ForkTaskEntry; readonly divided: boolean }) {
  const m = useMessages();
  const theme = useTheme();
  const canAct = useCanActOnTasks(task.environmentId) && !task.offline;
  const [undoing, setUndoing] = useState(false);
  return (
    <View>
      {divided ? <Divider /> : null}
      <View
        layout={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 14,
          paddingVertical: 8,
        }}
      >
        <View layout={{ flex: 1, gap: 2 }}>
          <Text fontSize={16} lineHeight={22} color={theme.foreground} numberOfLines={0}>
            {task.title}
          </Text>
          <Text fontSize={14} lineHeight={20} color={theme.muted}>
            {forkTaskEndedLabel(task.state, m)}
          </Text>
        </View>
        {canAct ? (
          <RowButton
            label={m(msg("Undo"))}
            disabled={undoing}
            onPress={() => {
              setUndoing(true);
              void undoTask(task).finally(() => setUndoing(false));
            }}
          />
        ) : null}
      </View>
    </View>
  );
}
