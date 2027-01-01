// fork: agent-messages. Everything a thread and one other agent wrote to each other, as one chat.
import { useAtomValue } from "@effect/atom-react";
import { LegendList } from "@legendapp/list/react-native";
import { type StaticScreenProps, useNavigation } from "@react-navigation/native";
import {
  type ForkAgentMessage,
  forkAgentMessagesIn,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import { requestThreadMessageJump } from "@t3tools/client-runtime/thread-message-jump";
import { EnvironmentId, MessageId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react-native";
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { cn } from "../../lib/cn";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { useProject, useQuietThreadShell } from "../../state/entities";
import { useForkAgentTitles } from "../../state/fork-agent-filter";
import { useLinkedEnvironmentNameReader } from "../../state/peerLinks";
import { useEnvironmentPresentation } from "../../state/presentation";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useTimelineVisibleTurnItems } from "../../state/use-thread-detail";
import { CopyTextButton } from "./CopyTextButton";
import { ForkAgentIcon } from "./ForkAgentIcon";
import { FORK_AGENT_BOX } from "./ForkAgentRows";
import { ForkFoldedText } from "./ForkFoldedText";
import { QuestionMarkdown } from "./ForkQuestionCard";
import { useReturnToThread } from "./thread-inspector-navigation";
import { useMessageTimeFormatter } from "./useMessageTimeFormatter";
import { useOpenThreadLink } from "./useOpenThreadLink";

type Params = {
  readonly environmentId: string;
  readonly threadId: string;
  /** The other agent's key. */
  readonly agent: string;
  /** The message it was opened from. */
  readonly at?: string;
};

function ForkAgentConversation({ route }: StaticScreenProps<Params>) {
  const gt = useGT();
  const navigation = useNavigation();
  const returnToThread = useReturnToThread();
  const insets = useSafeAreaInsets();
  const { agent, at } = route.params;
  const environmentId = EnvironmentId.make(route.params.environmentId);
  const threadId = ThreadId.make(route.params.threadId);
  const thread = useMemo(() => ({ environmentId, threadId }), [environmentId, threadId]);
  const rows = useTimelineVisibleTurnItems(thread);
  const messages = useMemo(
    () =>
      forkAgentMessagesIn(
        rows.map(({ item }) => item),
        environmentId,
      ).filter(({ peer }) => peer.key === agent),
    [rows, environmentId, agent],
  );
  const attached = useMemo(
    () =>
      new Map(
        rows.flatMap(({ item }) =>
          item.type === "user_message" && item.attachments.length > 0
            ? [[item.id as string, item.attachments.length] as const]
            : [],
        ),
      ),
    [rows],
  );
  const shell = useQuietThreadShell(thread);
  const project = useProject(shell && { environmentId, projectId: shell.projectId });
  const peer = messages.at(-1)?.peer ?? null;
  const peers = useMemo(() => (peer ? [peer] : []), [peer]);
  const name = useForkAgentTitles(peers)[0] ?? gt`Agent`;
  const openThread = useOpenThreadLink(environmentId);
  const linkedName = useLinkedEnvironmentNameReader(environmentId);
  const reached = useEnvironmentPresentation(peer?.ref?.environmentId ?? null).presentation;
  const history = useAtomValue(environmentThreadDetails.historyAtom(thread));
  const loadEarlier = useAtomCommand(threadEnvironment.loadEarlierHistory, {
    label: "load earlier thread history",
    reportFailure: false,
  });
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set<string>());
  const start = messages.findIndex(({ itemId }) => itemId === at);
  const ref = peer?.ref ?? null;
  const canOpen = ref !== null && (reached !== null || linkedName(ref.environmentId) !== undefined);

  return (
    <>
      <AppBar
        title={name}
        subtitle={shell?.title ?? null}
        onBack={() => (navigation.canGoBack() ? navigation.goBack() : returnToThread(thread))}
        actions={
          canOpen
            ? [
                {
                  accessibilityLabel: gt`Open thread`,
                  icon: "arrow.up.right",
                  onPress: () => openThread(ref, name),
                },
              ]
            : []
        }
        optionsVersion={`${name}:${canOpen}`}
      />
      <ScreenContent surface="screen">
        <LegendList
          renderScrollComponent={NativeScrollView}
          className="flex-1 bg-screen"
          data={messages}
          extraData={{ open, attached, name, title: shell?.title }}
          keyExtractor={({ itemId }) => itemId}
          estimatedItemSize={190}
          // Where it was opened from, or the latest.
          {...(start >= 0 && start < messages.length - 1
            ? { initialScrollIndex: start }
            : { initialScrollAtEnd: true })}
          maintainVisibleContentPosition
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{
            width: "100%",
            maxWidth: 720,
            alignSelf: "center",
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: Math.max(insets.bottom, 16) + 8,
          }}
          ListHeaderComponent={
            history.hasMoreHistory ? (
              <View className="self-center pb-3">
                <Button
                  label={
                    history.loading ? gt`Loading earlier activity…` : gt`Load earlier activity`
                  }
                  tone="secondary"
                  icon="chevron.up"
                  disabled={history.loading}
                  loading={history.loading}
                  onPress={() => void loadEarlier({ environmentId, input: { threadId } })}
                />
              </View>
            ) : null
          }
          ListEmptyComponent={
            <AppText
              textRole="body"
              className="pt-6 text-center text-foreground-muted"
            >{gt`No messages loaded`}</AppText>
          }
          renderItem={({ item, index }) => (
            <ConversationMessage
              message={item}
              continues={messages[index - 1]?.direction === item.direction}
              name={item.direction === "out" ? (shell?.title ?? gt`This thread`) : name}
              thread={item.direction === "out" ? thread : ref}
              place={{ ...thread, workspaceRoot: project?.workspaceRoot ?? null }}
              files={attached.get(item.itemId) ?? 0}
              open={open.has(item.itemId)}
              onToggle={() =>
                setOpen((current) => {
                  const next = new Set(current);
                  if (!next.delete(item.itemId)) next.add(item.itemId);
                  return next;
                })
              }
              onShow={() => {
                requestThreadMessageJump(
                  scopedThreadKey(environmentId, threadId),
                  MessageId.make(item.messageId ?? item.itemId),
                );
                returnToThread(thread);
              }}
            />
          )}
        />
      </ScreenContent>
    </>
  );
}

/** What the app's stack opens. */
export const forkAgentScreen = { screen: ForkAgentConversation };

/** The user is never in this exchange, so the right side is this thread's own agent. */
function ConversationMessage(props: {
  readonly message: ForkAgentMessage;
  readonly continues: boolean;
  readonly name: string;
  readonly thread: ForkAgentMessage["peer"]["ref"];
  readonly place: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly workspaceRoot: string | null;
  };
  readonly files: number;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onShow: () => void;
}) {
  const gt = useGT();
  const formatTime = useMessageTimeFormatter();
  const { message, files } = props;
  const sent = message.direction === "out";
  return (
    <View
      className={cn("w-[88%]", sent && "self-end")}
      style={{ marginTop: props.continues ? 8 : 20 }}
    >
      {props.continues ? null : (
        <View className="flex-row items-center gap-1.5 px-1 pb-1.5">
          <ForkAgentIcon thread={props.thread} />
          <AppText
            accessibilityRole="header"
            textRole="footnote"
            numberOfLines={1}
            className="min-w-0 shrink font-t3-medium text-foreground"
          >
            {props.name}
          </AppText>
        </View>
      )}
      <View
        className={cn("rounded-2xl border px-3.5 pb-1 pt-1", FORK_AGENT_BOX, sent && "bg-subtle")}
      >
        <View className="min-h-9 flex-row flex-wrap items-center justify-between gap-x-3">
          <AppText
            textRole="footnote"
            className={cn(
              "tabular-nums",
              message.failed ? "text-danger-foreground" : "text-foreground-muted",
            )}
          >
            {message.failed ? gt`Not delivered` : message.at === "" ? "" : formatTime(message.at)}
          </AppText>
          <Pressable
            accessibilityRole="button"
            hitSlop={{ top: 6, bottom: 4, left: 16, right: 12 }}
            className="min-h-9 justify-center active:opacity-60"
            onPress={props.onShow}
          >
            <AppText textRole="footnote" className="text-foreground-muted">
              {gt`Show in thread`}
            </AppText>
          </Pressable>
        </View>
        <ForkFoldedText
          lines={9}
          open={props.open}
          onToggle={props.onToggle}
          tinted={sent}
          trailing={
            <CopyTextButton
              accessibilityLabel={gt`Copy message`}
              text={message.text}
              buttonSize={28}
              iconSize={13}
            />
          }
        >
          <QuestionMarkdown value={message.text} {...props.place} />
        </ForkFoldedText>
        {files > 0 ? (
          <AppText textRole="footnote" className="pb-2 text-foreground-muted">
            {gt`Files in the thread: ${{ count: files }}`}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}
