import { RegistryContext, useAtomValue } from "@effect/atom-react";
import {
  AuthOrchestrationOperateScope,
  AuthTerminalReadScope,
  AuthTerminalOperateScope,
} from "@t3tools/contracts/auth";
import {
  forkPreparedActionData,
  type ForkPreparedAction as Action,
} from "@t3tools/contracts/forkPreparedAction";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { accessProduct, accessSignsIn } from "@t3tools/client-runtime/fork-access-card";
import { useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CopyIcon,
  SquareTerminalIcon,
} from "lucide-react";
import * as Atom from "effect/reactivity/Atom";
import { isAtomCommandOutcomeUnknown } from "@t3tools/client-runtime/state/runtime";
import { type ReactNode, useContext, useState } from "react";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { useDeadlinePassed } from "../../hooks/useDeadline";
import { cn, randomUUID } from "../../lib/utils";
import { useQuietThreadShell } from "../../state/entities";
import { useEnvironment } from "../../state/environments";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { useKnownTerminalSessions } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  ACCESS_LINE,
  AccessFrame,
  AccessLogo,
  AccessShow,
  AccessWaiting,
} from "./ForkAccessSurface";
import type { AccessPlace } from "./ForkInboxSignIn";
import { TerminalViewport } from "../ThreadTerminalDrawer";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";

type Target = { threadRef: ScopedThreadRef; requestId: RuntimeRequestId; disabled: boolean };

/** What the place that shows the card adds to it. */
type Place = AccessPlace & {
  /** The user finished it, here or by hand. */
  readonly onDone?: (() => void) | undefined;
  /** The page names the task above the card. */
  readonly titled?: boolean;
  readonly page?: boolean;
};

export function ForkPreparedAction({
  question,
  place = {},
  ...target
}: Target & { question: OrchestrationV2UserInputQuestion; place?: Place }) {
  const { forkPreparedAction: action, forkRevision: revision } = question;
  if (
    !action ||
    !revision ||
    !question.forkTask ||
    !question.forkManualAuth ||
    !target.requestId.startsWith("fork:inbox:")
  )
    return null;
  const key = JSON.stringify([
    target.threadRef.environmentId,
    target.threadRef.threadId,
    target.requestId,
    revision,
    forkPreparedActionData(action),
  ]);
  return (
    <ActionCard
      key={key}
      launchKey={key}
      {...target}
      action={action}
      revision={revision}
      title={question.question}
      place={place}
    />
  );
}

type Launch = {
  phase: "idle" | "opening" | "sent" | "unknown" | "failed" | "cancelled" | "closing";
  terminalId?: string;
};

// Keep the same terminal available when switching between thread and global Inbox.
const launches = Atom.family((_key: string) =>
  Atom.make<Launch>({ phase: "idle" }).pipe(Atom.setIdleTTL(30 * 60_000)),
);

function ActionCard({
  launchKey,
  threadRef,
  requestId,
  disabled,
  action,
  revision,
  title,
  place,
}: Target & {
  launchKey: string;
  action: Action;
  revision: number;
  title: string;
  place: Place;
}) {
  const gt = useGT();
  const { environmentId, threadId } = threadRef;
  const environment = useEnvironment(environmentId);
  const thread = useQuietThreadShell(threadRef);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const canRead = useEnvironmentScope(environmentId, AuthTerminalReadScope);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const canWrite = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const machine = environment?.serverConfig?.environment;
  const supported =
    machine?.environmentId === environmentId &&
    (machine.platform.os === "linux" || machine.platform.os === "darwin");
  const authorized = useAtomValue(terminalEnvironment.write.permissionAtom(environmentId));
  const permitted =
    canRead &&
    canOperate &&
    canWrite &&
    authorized &&
    supported &&
    environment?.connection.phase === "connected";
  const open = useAtomCommand(terminalEnvironment.open);
  const write = useAtomCommand(terminalEnvironment.write);
  const close = useAtomCommand(terminalEnvironment.close);
  const expires = action.expiresAt ? Date.parse(action.expiresAt) : null;
  const expired = useDeadlinePassed(expires);
  const registry = useContext(RegistryContext);
  const launch = launches(launchKey);
  const { phase, terminalId } = useAtomValue(launch);
  const [show, setShow] = useState(false);
  const sessions = useKnownTerminalSessions(threadRef);
  const summary = sessions?.find((s) => s.target.terminalId === terminalId)?.state.summary;
  const ended = summary?.status === "exited" || summary?.status === "error";
  const success = summary?.status === "exited" && summary.exitCode === 0 && !summary.exitSignal;
  const running = (phase === "sent" || phase === "unknown") && !ended;
  const busy = phase === "opening" || phase === "closing";
  const run = async () => {
    if (
      disabled ||
      !permitted ||
      registry.get(launch).phase !== phase ||
      running ||
      busy ||
      (expires !== null && expires <= Date.now())
    )
      return;
    const id = "fork-inbox-" + randomUUID();
    registry.set(launch, { phase: "opening" });
    const target = { threadId, terminalId: id };
    const result = await open({ environmentId, input: { ...target, cwd: action.cwd } });
    if (result._tag === "Success") {
      const pid = result.value.pid;
      if (
        pid &&
        result.value.status === "running" &&
        result.value.supportsConditionalWrites &&
        result.value.cwd === action.cwd &&
        result.value.threadId === threadId &&
        result.value.terminalId === id &&
        registry.get(launch).phase === "opening" &&
        (expires === null || expires > Date.now()) &&
        [AuthTerminalReadScope, AuthTerminalOperateScope, AuthOrchestrationOperateScope].every(
          (scope) => readEnvironmentScope(environmentId, scope),
        )
      ) {
        const sent = await write({
          environmentId,
          input: {
            ...target,
            expectedPid: pid,
            data: forkPreparedActionData(action),
            forkInboxAction: { requestId, revision },
          },
        });
        if (
          (sent._tag === "Success" || isAtomCommandOutcomeUnknown(sent)) &&
          registry.get(launch).phase === "opening"
        ) {
          registry.set(launch, {
            phase: sent._tag === "Success" ? "sent" : "unknown",
            terminalId: id,
          });
          setShow(true);
          return;
        }
      }
      const closed = await close({ environmentId, input: target });
      if (closed._tag === "Failure")
        return registry.set(launch, { phase: "unknown", terminalId: id });
    }
    registry.set(launch, {
      phase: registry.get(launch).phase === "closing" ? "cancelled" : "failed",
    });
  };
  const cancel = async () => {
    registry.set(launch, { phase: "closing", ...(terminalId && { terminalId }) });
    if (!terminalId) return;
    const result = await close({ environmentId, input: { threadId, terminalId } });
    if (result._tag === "Failure") return registry.set(launch, { phase: "unknown", terminalId });
    setShow(false);
    registry.set(launch, { phase: "cancelled" });
  };
  function progress() {
    if (!supported) return gt`Requires macOS or Linux`;
    if (environment?.connection.phase !== "connected") return gt`Disconnected`;
    if (!permitted) return gt`Limited permissions`;
    if (phase === "opening") return gt`Opening terminal…`;
    if (phase === "closing") return gt`Stopping…`;
    if (phase === "cancelled") return gt`Cancelled`;
    if (phase === "failed") return gt`Could not start command`;
    if (phase === "unknown") return gt`Check terminal output`;
    if (running) return gt`Running…`;
    if (success) return action.verify ? gt`Verified` : gt`Completed`;
    return ended ? gt`Command failed` : null;
  }
  const status = progress();
  const stop = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!canWrite || phase === "closing"}
      onClick={cancel}
    >{gt`Cancel`}</Button>
  );
  const dialog = terminalId && (
    <Dialog open={show} onOpenChange={setShow}>
      <DialogPopup className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {environment?.label || environmentId} / {thread?.title || threadId}
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="h-[50dvh]">
            <TerminalViewport
              threadRef={threadRef}
              threadId={threadId}
              terminalId={terminalId}
              cwd={action.cwd}
              terminalLabel={gt`Terminal`}
              advancedTypography={false}
              onSessionExited={() => {}}
              autoFocus
              visible={show}
              keybindings={keybindings}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-sm">
            {status}
            {(busy || running) && stop}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
  const product = accessProduct(`${title} ${action.command}`);
  const waits = expires !== null && !running && !success && !expired;
  // Trouble reads as an error. Everything else is what the terminal is doing.
  const trouble =
    phase === "failed" || phase === "unknown" || !permitted || (ended && !success)
      ? status
      : expired && !running && !success
        ? gt`Expired`
        : null;
  return (
    <AccessFrame
      icon={<AccessLogo icon={product?.icon ?? "terminal"} className="size-8" />}
      name={product?.name ?? gt`Terminal`}
      line={place.titled ? gt`Sign in from the terminal` : title}
      longLine
      where={environment?.label || environmentId}
      error={trouble}
      start={waits ? null : place.start}
      page={place.page}
      end={
        <>
          {terminalId ? (
            <Button
              type="button"
              size="sm-touch"
              variant="ghost-muted"
              onClick={() => setShow(true)}
            >
              {gt`View terminal`}
            </Button>
          ) : null}
          {place.onDecline && !success ? (
            <Button
              type="button"
              size="sm-touch"
              variant="ghost-muted"
              disabled={disabled}
              onClick={place.onDecline}
            >
              {gt`Decline`}
            </Button>
          ) : null}
          {place.onDone && !success && !running && !busy ? (
            <Button
              type="button"
              size="sm-touch"
              variant="ghost-muted"
              disabled={disabled}
              onClick={place.onDone}
            >
              {gt`Mark done`}
            </Button>
          ) : null}
          {running || busy ? (
            <>
              <AccessWaiting>{status}</AccessWaiting>
              {stop}
            </>
          ) : success ? (
            <span className="ml-1">
              <Button type="button" disabled={disabled} onClick={place.onDone}>
                {gt`Mark done`}
              </Button>
            </span>
          ) : (
            <span className="ml-1">
              <Button type="button" disabled={disabled || !permitted || expired} onClick={run}>
                {phase !== "idle"
                  ? gt`Retry`
                  : accessSignsIn(title, action.command)
                    ? gt`Sign in`
                    : gt`Run in terminal`}
              </Button>
            </span>
          )}
        </>
      }
      beneath={<CommandStrip action={action} />}
    >
      {success ? (
        <p
          role="status"
          className={cn(
            ACCESS_LINE,
            "flex items-center gap-2 px-4 py-3 text-sm font-medium text-success-foreground",
          )}
        >
          <CheckIcon aria-hidden className="size-4 shrink-0" />
          {status}
        </p>
      ) : null}
      {waits ? <AccessShow heading={gt`Run it before it expires`} expiresAt={expires} /> : null}
      {dialog}
    </AccessFrame>
  );
}

/** The exact command, tucked under the card and open to read before it runs. */
function CommandStrip({ action }: { action: Action }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronUpIcon : ChevronDownIcon;
  return (
    <div
      dir="ltr"
      className="mx-2.5 -mt-3 rounded-b-2xl bg-foreground/[0.025] px-3 pt-3 pb-1 text-muted-foreground ring-1 ring-foreground/6 dark:bg-white/4 dark:ring-white/8"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? gt`Hide command` : gt`Show command`}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-center gap-2 rounded pt-2 pb-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <SquareTerminalIcon aria-hidden className="size-4 shrink-0" />
        {open ? (
          <span className="min-w-0 flex-1 text-xs font-medium">{gt`Commands`}</span>
        ) : (
          <code className="min-w-0 flex-1 truncate text-xs">{action.command}</code>
        )}
        <Chevron aria-hidden className="size-3.5 shrink-0" />
      </button>
      {open ? (
        <dl className="flex flex-col gap-1.5 pt-1 pb-2 text-sm">
          <Line label={gt({ context: "terminal command" })`Command`}>
            <CommandLine command={action.command} />
          </Line>
          {action.verify ? (
            <Line label={gt`Verify with`}>
              <CommandLine command={action.verify} />
            </Line>
          ) : null}
          <Line label={gt`Folder`}>
            <code className="block py-1.5 text-xs text-foreground wrap-anywhere">{action.cwd}</code>
          </Line>
        </dl>
      ) : null}
    </div>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[8.25rem_minmax(0,1fr)]">
      <dt className="py-1 text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function CommandLine({ command }: { command: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div className="flex items-start gap-2 rounded-md bg-muted px-2 py-1">
      <code dir="ltr" className="min-w-0 flex-1 py-0.5 text-xs whitespace-pre-wrap wrap-anywhere">
        {command}
      </code>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={isCopied ? gt`Copied` : gt`Copy command`}
        onClick={() => copyToClipboard(command, undefined)}
      >
        {isCopied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </div>
  );
}
