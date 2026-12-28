import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import type { DetailRoutes } from "../../routes.ts";
import { msg } from "gt-i18n";
import { accessProduct, accessSignsIn } from "@t3tools/client-runtime/fork-access-card";
import { type ReactNode, useState } from "react";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { randomUUID as uuid } from "../../platform/native.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/server.ts";
import { terminalEnvironment, useKnownTerminalSessions } from "../../state/terminal.ts";
import { useDeadlinePassed } from "../../state/threadList.ts";
import { environmentThreadDetails } from "../../state/threads.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { copyText } from "../../ui/uikit.ts";
import { useTheme } from "../../ui/theme.ts";
import monoFont from "../../assets/fonts/MesloLGS-NF-Regular.ttf";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { forkPreparedActionData } from "@t3tools/contracts/forkPreparedAction";
import {
  usePreparedAction,
  type ActionProps,
} from "../../../../mobile/src/state/forkPreparedAction.ts";

import { AccessButton, AccessFrame, AccessLogo, AccessQuietButton } from "./ForkAccessFrame.tsx";
import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";

/** What the place that shows the card adds to it. */
export interface AccessPlace {
  readonly disabled: boolean;
  /** Left out where the page has its own snooze. */
  readonly start?: ReactNode;
  readonly onDecline?: (() => void) | undefined;
  /** The user finished it, here or by hand. */
  readonly onDone?: (() => void) | undefined;
}

export function ForkPreparedAction({
  question,
  place,
  ...target
}: Pick<ActionProps, "threadRef" | "requestId"> & {
  readonly question: ThreadUserInputQuestion;
  readonly place: AccessPlace;
}) {
  const { forkPreparedAction: action, forkRevision: revision } = question;
  if (
    !action ||
    !revision ||
    !question.forkManualAuth ||
    !question.forkTask ||
    !target.requestId.startsWith("fork:inbox:")
  )
    return null;
  return (
    <ActionCard
      key={`${revision}:${forkPreparedActionData(action)}`}
      {...target}
      action={action}
      revision={revision}
      title={question.question}
      place={place}
    />
  );
}

function ActionCard(props: ActionProps & { readonly title: string; readonly place: AccessPlace }) {
  const { threadRef, requestId, action, title, place } = props;
  const { environmentId, threadId } = threadRef;
  const m = useMessages();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
  const host = useAtomValue(environmentPresentations.presentationsAtom).get(environmentId);
  const machine = host?.serverConfig?.environment;
  const { sessions } = useKnownTerminalSessions(threadRef);
  const expired = useDeadlinePassed(action.expiresAt ? Date.parse(action.expiresAt) : null);
  // Its page can open before anything else read the thread the terminal belongs to.
  const loaded = useAtomValue(environmentThreadDetails.pendingRequestsAtom(threadRef), (requests) =>
    Boolean(requests),
  );
  const canAnswer = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const launch = usePreparedAction(props, {
    registry: appAtomRegistry,
    terminal: terminalEnvironment,
    sessions,
    readScope: readEnvironmentScope,
    uuid,
    expired,
    canAnswer,
    supported:
      host?.connection.phase === "connected" &&
      machine?.environmentId === environmentId &&
      (machine.platform.os === "linux" || machine.platform.os === "darwin"),
    current: () =>
      appAtomRegistry
        .get(environmentThreadDetails.pendingRequestsAtom(threadRef))
        ?.userInputs.find((r) => r.requestId === requestId)?.questions[0],
    show: (terminalId) =>
      navigation.push("ThreadTerminal", { environmentId, threadId, terminalId }),
  });
  const label = launch.busy
    ? m(msg("Opening…"))
    : launch.existing
      ? m(msg("Open terminal"))
      : launch.failed
        ? m(msg("Retry"))
        : accessSignsIn(title, action.command)
          ? m(msg("Sign in"))
          : m(msg("Run in terminal"));
  const product = accessProduct(`${title} ${action.command}`);
  const problem = expired
    ? m(msg("Expired. Ask for a new request."))
    : !launch.available
      ? m(msg("Ask the host owner for terminal access or a manual sign-in option."))
      : launch.failed
        ? m(msg("Check the terminal and refresh the request before retrying."))
        : null;
  const { disabled, onDecline, onDone } = place;
  return (
    <AccessFrame
      icon={<AccessLogo icon={product?.icon ?? "terminal"} size={32} />}
      name={product?.name ?? m(msg("Terminal"))}
      line={title}
      longLine
      where={machine?.label ?? host?.entry.target.label ?? environmentId}
      error={problem}
      start={place.start}
      end={
        <>
          {onDone ? (
            <AccessQuietButton label={m(msg("Mark done"))} disabled={disabled} onPress={onDone} />
          ) : null}
          {onDecline ? (
            <AccessQuietButton label={m(msg("Decline"))} disabled={disabled} onPress={onDecline} />
          ) : null}
          <AccessButton
            label={label}
            disabled={launch.disabled || !loaded}
            onPress={() => void launch.press()}
          />
        </>
      }
      beneath={<CommandStrip action={action} />}
    />
  );
}

/** The exact command, tucked under the card and open to read before it runs. */
function CommandStrip({ action }: { readonly action: ActionProps["action"] }) {
  const m = useMessages();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View
      layout={{ marginHorizontal: 10, paddingHorizontal: 12, paddingBottom: open ? 12 : 0 }}
      style={{ background: theme.subtle, cornerRadius: 14 }}
    >
      <View layout={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="apple.terminal" size={15} color={theme.muted} />
        <Text
          {...(open ? { fontWeight: "medium" as const } : { font: monoFont })}
          fontSize={12}
          color={theme.muted}
          numberOfLines={1}
          layout={{ flex: 1 }}
        >
          {open ? m(msg("Commands")) : action.command}
        </Text>
        <Icon name={open ? "chevron.up" : "chevron.down"} size={11} color={theme.muted} />
        <MenuOverlay
          items={[]}
          onSelect={() => {}}
          accessibilityTitle={open ? m(msg("Hide command")) : m(msg("Show command"))}
          onPress={() => setOpen(!open)}
        />
      </View>
      {open ? (
        <>
          <CopyableCommand label={m(msg("Command"))} value={action.command} />
          {action.verify ? (
            <CopyableCommand label={m(msg("Verify with"))} value={action.verify} />
          ) : null}
          <CopyableCommand label={m(msg("Working directory"))} value={action.cwd} />
        </>
      ) : null}
    </View>
  );
}

function CopyableCommand(props: { readonly label: string; readonly value: string }) {
  const m = useMessages();
  const theme = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <Text fontSize={14} color={theme.muted} layout={{ marginTop: 10, marginBottom: 4 }}>
        {props.label}
      </Text>
      <View
        layout={{
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 6,
          paddingLeft: 12,
        }}
        style={{ background: theme.groupedCard, cornerRadius: 12 }}
      >
        <Text
          font={monoFont}
          fontSize={13}
          lineHeight={20}
          color={theme.foreground}
          layout={{ flex: 1, paddingVertical: 10 }}
        >
          {props.value}
        </Text>
        <View layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Icon name={copied ? "checkmark" : "doc.on.doc"} size={16} color={theme.iconMuted} />
          <MenuOverlay
            items={[]}
            onSelect={() => {}}
            accessibilityTitle={m(msg`Copy ${{ label: props.label }}`)}
            onPress={() => {
              copyText(props.value);
              setCopied(true);
            }}
          />
        </View>
      </View>
    </>
  );
}
