import { StackActions, useNavigation } from "@react-navigation/native";
import { msg, useMessages } from "gt-react-native";
import { accessProduct, accessSignsIn } from "@t3tools/client-runtime/fork-access-card";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { cn } from "../../lib/cn";
import { copyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { AppText } from "../../components/ui/AppText";
import { useDeadlinePassed } from "../../lib/clock";
import { uuidv4 as uuid } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentPresentations } from "../../state/presentation";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { environmentThreadDetails } from "../../state/threads";
import { useKnownTerminalSessions } from "../../state/use-terminal-session";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { forkPreparedActionData } from "@t3tools/contracts/forkPreparedAction";
import { usePreparedAction, type ActionProps } from "../../state/forkPreparedAction";

import { AccessButton, AccessFrame, AccessLogo, AccessQuietButton } from "./ForkAccessFrame";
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
  question: ThreadUserInputQuestion;
  place: AccessPlace;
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

function ActionCard({
  title,
  place,
  ...props
}: ActionProps & { readonly title: string; readonly place: AccessPlace }) {
  const { threadRef, requestId, action } = props;
  const { environmentId, threadId } = threadRef;
  const m = useMessages();
  const navigation = useNavigation();
  const host = useAtomValue(environmentPresentations.presentationsAtom).get(environmentId);
  const machine = host?.serverConfig?.environment;
  const { sessions } = useKnownTerminalSessions(threadRef);
  const expired = useDeadlinePassed(action.expiresAt ? Date.parse(action.expiresAt) : null);
  // The launch checks the request once more in its thread, which a page has to load first.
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
      navigation.dispatch(
        StackActions.push("ThreadTerminal", { environmentId, threadId, terminalId }),
      ),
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
  const [open, setOpen] = useState(false);
  return (
    <View className="mx-2.5 rounded-b-2xl border border-t-0 border-border bg-subtle px-3 pb-1.5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={open ? m(msg("Hide command")) : m(msg("Show command"))}
        accessibilityState={{ expanded: open }}
        className="min-h-11 flex-row items-center gap-2 active:opacity-60"
        onPress={() => setOpen(!open)}
      >
        <SymbolView name="apple.terminal" size={15} tintColorClassName="accent-foreground-muted" />
        <AppText
          className={cn(
            "min-w-0 flex-1 text-xs leading-5 text-foreground-muted",
            open ? "font-t3-medium" : "font-mono",
          )}
          numberOfLines={1}
        >
          {open ? m(msg("Commands")) : action.command}
        </AppText>
        <SymbolView
          name={open ? "chevron.up" : "chevron.down"}
          size={11}
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
      {open ? (
        <View className="pb-2">
          <CopyableCommand label={m(msg("Command"))} value={action.command} />
          {action.verify ? (
            <CopyableCommand label={m(msg("Verify with"))} value={action.verify} />
          ) : null}
          <CopyableCommand label={m(msg("Working directory"))} value={action.cwd} />
        </View>
      ) : null}
    </View>
  );
}

function CopyableCommand(props: { readonly label: string; readonly value: string }) {
  const m = useMessages();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <AppText textRole="footnote" className="mb-1 mt-2.5 text-foreground-muted">
        {props.label}
      </AppText>
      <View className="flex-row items-start gap-1.5 rounded-xl bg-grouped-card py-2.5 pl-3 pr-1.5">
        <AppText selectable className="min-w-0 flex-1 font-mono text-sm leading-5">
          {props.value}
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={m(msg`Copy ${{ label: props.label }}`)}
          hitSlop={12}
          className="mx-1 mt-0.5 active:opacity-60"
          onPress={() => {
            copyTextWithHaptic(props.value);
            setCopied(true);
          }}
        >
          <SymbolView
            name={copied ? "checkmark" : "doc.on.doc"}
            size={16}
            weight="medium"
            tintColorClassName="accent-icon-muted"
          />
        </Pressable>
      </View>
    </>
  );
}
