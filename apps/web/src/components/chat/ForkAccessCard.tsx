// fork: access-card. What an agent asked for with request_secret: a value, a code or a press.
import {
  accessAnswer,
  accessDeadlines,
  accessDigits,
  accessDone,
  accessIcon,
  accessUnconfirmed,
  accessView,
  CODE_LENGTH,
} from "@t3tools/client-runtime/fork-access-card";
import {
  configuredSecretSources,
  secretRequestDisplay,
  secretRequestFailureMessage,
  type SecretRequestInput,
  type SecretRequestItem,
  secretRequestPrivacyNote,
  secretRequestReference,
  type SecretRequestReply,
  secretRequestValue,
} from "@t3tools/client-runtime/secret-request";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { hasFeatureFlag } from "@t3tools/client-runtime/state/server";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { type EnvironmentId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ForkAccessAct } from "@t3tools/contracts/forkAccessCard";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { T, useGT, useMessages } from "gt-react";
import {
  AlarmClockOffIcon,
  ArrowUpRightIcon,
  CheckCircle2Icon,
  ClockIcon,
  EyeIcon,
  EyeOffIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { useNowAfterDeadlines } from "../../hooks/useDeadline";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { ensureLocalApi } from "../../localApi";
import { refreshForkInbox } from "../../state/forkInbox";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { OnePasswordIcon } from "../Icons";
import { snoozeWakeLabel } from "../Sidebar.snooze";
import { ItemActionHint } from "../inbox/ItemAction";
import { Button } from "../ui/button";
import {
  ACCESS_LABEL,
  ACCESS_LINE,
  AccessFact,
  AccessFrame,
  AccessLogo,
  AccessShow,
  AccessWaiting,
} from "./ForkAccessSurface";
import { DRAFT_SHEET } from "./CommaClosedDraft";
import { AccessForm } from "./ForkAccessForm";
import { SnoozeMenu } from "./ForkInboxSnooze";
import { SecretRequestCard } from "./SecretRequestCard";

export function ForkAccessCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
  /** An Inbox page has its own snooze. */
  readonly page?: boolean;
  /** Words wait in the page's reply box, which would be left behind. */
  readonly held?: boolean;
}) {
  const { item } = props;
  const m = useMessages();
  const display = secretRequestDisplay(item, props.visibility, m);
  const now = useNowAfterDeadlines(accessDeadlines(item).filter((at) => at !== null));
  if (display.kind === "pending")
    return accessUnconfirmed(item, now) ? (
      <ClosedCard {...props} outcome="ended" label="" />
    ) : (
      <OpenCard {...props} />
    );
  if (display.kind === "pending-elsewhere" || !item.forkAccess)
    return <SecretRequestCard {...props} />;
  return <ClosedCard {...props} outcome={display.outcome} label={display.label} />;
}

function ClosedCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly visibility: OrchestrationV2ProjectedTurnItem["visibility"];
  readonly outcome: "saved" | "declined" | "ended";
  readonly label: string;
}) {
  const { environmentId, item } = props;
  const gt = useGT();
  const m = useMessages();
  const answer = useAtomCommand(serverEnvironment.answerSecretRequest, {
    label: "reopen secret request",
    reportFailure: false,
    reportDefect: false,
  });
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const now = useNowAfterDeadlines(accessDeadlines(item).filter((at) => at !== null));
  const unconfirmed = accessUnconfirmed(item, now);
  const saved = props.outcome === "saved" && !unconfirmed;
  const access = item.forkAccess;
  const reopen = async () => {
    const input = accessAnswer(item, { type: "reopen" }, {});
    if (!input || pending) return;
    setPending(true);
    setFailure(null);
    const result = await answer({ environmentId, input }).finally(() => setPending(false));
    if (result._tag === "Success") void refreshForkInbox(environmentId);
    else if (!isAtomCommandInterrupted(result))
      setFailure(secretRequestFailureMessage(squashAtomCommandFailure(result), m));
  };
  return (
    <section
      data-v2-item-type={item.type}
      data-access-closed=""
      aria-label={item.label}
      className={cn(DRAFT_SHEET, "max-w-[36rem] text-sm")}
    >
      <div className="flex min-h-11 items-center gap-2.5 py-1.5 pr-2 pl-3.5">
        <AccessLogo icon={accessIcon(item)} className="size-4" />
        <span dir="auto" className="min-w-0 shrink-0 truncate font-medium">
          {item.label}
        </span>
        <span dir="auto" className="min-w-0 flex-1 truncate text-muted-foreground">
          {access?.line}
        </span>
        <span
          role="status"
          className={cn(
            "flex max-w-[60%] min-w-0 shrink-0 items-center gap-1.5 pr-1.5",
            saved ? "text-success-foreground" : "text-muted-foreground",
          )}
        >
          {saved ? <CheckCircle2Icon aria-hidden className="size-3.5 shrink-0" /> : null}
          <span className="truncate">{accessDone(item, saved ? gt`Done` : props.label, m)}</span>
        </span>
        {unconfirmed && props.visibility === "local" ? (
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            disabled={pending || !canOperate}
            onClick={() => void reopen()}
          >
            <T>Try again</T>
          </Button>
        ) : null}
      </div>
      {failure ? (
        <p role="alert" className="px-3.5 pb-2.5 text-destructive-foreground">
          {failure}
        </p>
      ) : null}
    </section>
  );
}

type FillSecret = (value: string) => boolean;
const pendingRequests = new Map<string, Set<FillSecret>>();

/** A key pasted into the composer goes to the newest open card with an empty field for one. */
export function fillPendingSecretRequest(
  environmentId: EnvironmentId,
  threadId: string,
  value: string,
) {
  const requests = pendingRequests.get(`${environmentId}\u0000${threadId}`);
  return requests ? [...requests].reverse().some((fill) => fill(value)) : false;
}

const NO_PROVIDERS: ServerSettings["secretProviders"] = {};

function useSources(environmentId: EnvironmentId) {
  const m = useMessages();
  const config = serverEnvironment.configValueAtom(environmentId);
  const supported = useAtomValue(
    config,
    (value) => hasFeatureFlag(value, "secretProviders") && value?.secretRequestReferences === true,
  );
  const providers = useAtomValue(
    config,
    (value) => value?.settings.secretProviders ?? NO_PROVIDERS,
  );
  const permitted = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  return supported && permitted ? configuredSecretSources(providers, m) : [];
}

const TYPED = "typed";

function OpenCard({
  environmentId,
  item,
  page = false,
  held = false,
}: {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly page?: boolean;
  readonly held?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const id = useId();
  const answer = useAtomCommand(serverEnvironment.answerSecretRequest, {
    label: "answer secret request",
    // The failure cause holds the request; keep it out of the console.
    reportFailure: false,
    reportDefect: false,
  });
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const now = useNowAfterDeadlines(accessDeadlines(item).filter((at) => at !== null));
  const view = accessView(item, now, m);
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [picks, setPicks] = useState<Readonly<Record<string, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Enter and click can both submit before a render.
  const inFlight = useRef(false);
  const formRef = useRef<HTMLElement>(null);
  const configured = useSources(environmentId);
  const sources = view.inputs.length === 1 && !item.fields && !view.code ? configured : [];
  const [sourceId, setSourceId] = useState(TYPED);
  const [reference, setReference] = useState("");
  const source = sources.find((candidate) => candidate.id === sourceId);
  const disabled = submitting || !canOperate;
  const inputId = (index: number) => `${id}-${index}`;
  const errorId = `${id}-error`;
  const error = failure ?? view.error;

  const fill = useEffectEvent((value: string) => {
    if (inFlight.current || source || view.code) return false;
    const index = view.inputs.findIndex(
      (input) => input.secret && !secretRequestValue(values, input.key).trim(),
    );
    const input = view.inputs[index];
    if (!input) return false;
    flushSync(() => {
      setFailure(null);
      setValues((current) => ({ ...current, [input.key]: value }));
    });
    formRef.current?.ownerDocument.getElementById(inputId(index))?.focus();
    return true;
  });
  const requestKey = `${environmentId}\u0000${item.threadId}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- register the mounted request as a paste target for this thread
  useEffect(() => {
    const requests = pendingRequests.get(requestKey) ?? new Set<FillSecret>();
    const take = (value: string) => fill(value);
    pendingRequests.set(requestKey, requests.add(take));
    return () => {
      requests.delete(take);
      if (!requests.size) pendingRequests.delete(requestKey);
    };
  }, [requestKey]);

  const send = async (reply: SecretRequestReply | { readonly type: ForkAccessAct["act"] }) => {
    const choices = Object.fromEntries(
      view.rows.flatMap((row) => {
        const pick = picks[row.key];
        return row.options?.some(({ value }) => value === pick) ? [[row.key, pick!]] : [];
      }),
    );
    const input = accessAnswer(item, reply, choices);
    if (input === null || inFlight.current || !canOperate || (held && reply.type !== "decline"))
      return;
    inFlight.current = true;
    setSubmitting(true);
    setFailure(null);
    // A password field that leaves the page with text in it can prompt to save a login,
    // so the card is emptied before it closes; a failed answer puts the values back.
    const typed = reply.type === "save" ? reply.values : values;
    setValues({});
    const result = await answer({ environmentId, input }).finally(() => {
      inFlight.current = false;
      setSubmitting(false);
    });
    if (result._tag === "Success") {
      setReference("");
      setPicks({});
      void refreshForkInbox(environmentId);
      return;
    }
    // Six filled boxes would only be sent again, so a code starts over.
    if (!view.code) setValues(typed);
    if (!isAtomCommandInterrupted(result))
      setFailure(secretRequestFailureMessage(squashAtomCommandFailure(result), m));
  };

  const ready =
    view.button?.act !== "save" ||
    (source
      ? reference.trim() !== ""
      : (!view.code || (values[""] ?? "").length === CODE_LENGTH) &&
        accessAnswer(item, { type: "save", values }, {}) !== null);

  const focusEmpty = () => {
    const empty = view.inputs.findIndex((input) => !secretRequestValue(values, input.key).trim());
    formRef.current?.ownerDocument.getElementById(inputId(Math.max(empty, 0)))?.focus();
  };
  const press = () => {
    const { button } = view;
    if (!button || disabled || held) return;
    if (!ready) return;
    if (button.act !== "save") {
      // In the click, or the browser blocks the page.
      if (button.href) void ensureLocalApi().shell.openExternal(button.href);
      void send({ type: button.act });
    } else if (!source) void send({ type: "save", values });
    else if (secretRequestReference(source, reference) === undefined)
      setFailure(source.invalidReferenceMessage);
    else void send({ type: "reference", source, reference });
  };

  const inVault = view.vault ? (
    <Button
      type="button"
      size="sm-touch"
      variant="ghost-muted"
      disabled={disabled || held}
      onClick={() => void send({ type: "vault" })}
    >
      <OnePasswordIcon />
      <T>It’s in 1Password</T>
    </Button>
  ) : null;

  return (
    <AccessForm
      ref={formRef}
      data-v2-item-type={item.type}
      autoComplete="off"
      className="min-w-0"
      onSubmit={(event) => {
        event.preventDefault();
        press();
      }}
      // On click, not pointerdown: the mousedown that follows a pointerdown moves focus back off
      // the input. A click that ends a text selection leaves it alone so the text can be copied.
      onClick={(event) => {
        if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target))
          return;
        if (event.target.closest("input, button, a, [role=menu]")) return;
        const { ownerDocument } = event.currentTarget;
        if (ownerDocument.defaultView?.getSelection()?.isCollapsed === false) return;
        focusEmpty();
      }}
    >
      {view.inputs.length > 0 ? (
        <span id={`${id}-privacy`} className="sr-only">
          {secretRequestPrivacyNote(item, m)}
        </span>
      ) : null}
      <AccessFrame
        icon={<AccessLogo icon={view.icon} className="size-8" />}
        name={view.name}
        line={view.line}
        longLine={view.longLine}
        where={view.where}
        link={view.link}
        error={error}
        errorId={errorId}
        page={page}
        start={
          view.snooze && !page && item.forkRevision !== undefined ? (
            <CardSnooze
              environmentId={environmentId}
              item={item}
              revision={item.forkRevision}
              disabled={disabled}
            />
          ) : held ? (
            <ItemActionHint lead="off" />
          ) : null
        }
        above={
          // A phone's width has no room for it beside the buttons.
          inVault ? (
            <div className={cn(ACCESS_LINE, "px-1.5 py-1 @md/access:hidden")}>{inVault}</div>
          ) : null
        }
        end={
          <>
            {inVault ? <span className="@max-md/access:hidden">{inVault}</span> : null}
            <Button
              type="button"
              size="sm-touch"
              variant="ghost-muted"
              disabled={disabled}
              onClick={() => void send({ type: "decline" })}
            >
              <T>Decline</T>
            </Button>
            {view.button ? (
              <span className="ml-1">
                <Button type="submit" disabled={disabled || held || !ready}>
                  {view.button.label}
                  {view.button.opens ? <ArrowUpRightIcon aria-hidden /> : null}
                </Button>
              </span>
            ) : (
              <AccessWaiting>{view.waiting}</AccessWaiting>
            )}
          </>
        }
      >
        {view.heading !== undefined ? (
          <AccessShow
            id={`${id}-heading`}
            heading={view.heading}
            number={view.number}
            expiresAt={view.expiresAt}
          >
            {view.code && view.inputs.length > 0 ? (
              <Digits
                id={inputId(0)}
                labelledBy={`${id}-heading`}
                describedBy={error ? errorId : undefined}
                value={values[""] ?? ""}
                disabled={disabled}
                onChange={(digits) => {
                  setFailure(null);
                  setValues({ "": digits });
                  if (digits.length === CODE_LENGTH) {
                    void send({ type: "save", values: { "": digits } });
                  }
                }}
              />
            ) : null}
          </AccessShow>
        ) : null}
        {view.code
          ? null
          : view.inputs.map((input, index) =>
              source ? (
                <label
                  key="reference"
                  className={cn(ACCESS_LINE, "flex min-h-11 items-center gap-3 px-4 py-2")}
                >
                  <span className={ACCESS_LABEL}>{input.label}</span>
                  <input
                    id={inputId(index)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={source.referencePlaceholder}
                    value={reference}
                    disabled={disabled}
                    onChange={(event) => {
                      setReference(event.currentTarget.value);
                      setFailure(null);
                    }}
                    className={VALUE}
                  />
                </label>
              ) : (
                <ValueRow
                  key={input.key}
                  id={inputId(index)}
                  input={input}
                  value={secretRequestValue(values, input.key)}
                  disabled={disabled}
                  describedBy={error ? `${id}-privacy ${errorId}` : `${id}-privacy`}
                  invalid={Boolean(error)}
                  onChange={(value) => setValues((current) => ({ ...current, [input.key]: value }))}
                />
              ),
            )}
        {sources.length > 0 ? (
          <AccessFact
            row={{
              key: "source",
              label: gt`From`,
              value: "",
              options: [
                { value: TYPED, label: gt`Typed here` },
                ...sources.map(({ id: value, label }) => ({ value, label })),
              ],
            }}
            picked={sourceId}
            disabled={disabled}
            onPick={(value) => {
              setSourceId(value);
              setFailure(null);
            }}
          />
        ) : null}
        {view.rows.map((row) => (
          <AccessFact
            key={row.key}
            row={row}
            picked={picks[row.key]}
            disabled={disabled || view.button === undefined}
            onPick={(value) => setPicks((current) => ({ ...current, [row.key]: value }))}
          />
        ))}
      </AccessFrame>
    </AccessForm>
  );
}

// Only iPhone and iPad browsers have touch-callout, and they zoom the page into a field under 16px.
const VALUE =
  "block h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/80 disabled:opacity-64 supports-[-webkit-touch-callout:none]:text-base [&::-ms-reveal]:hidden";

function ValueRow(props: {
  readonly id: string;
  readonly input: SecretRequestInput;
  readonly value: string;
  readonly disabled: boolean;
  readonly describedBy: string;
  readonly invalid: boolean;
  readonly onChange: (value: string) => void;
}) {
  const { input } = props;
  const gt = useGT();
  const [shown, setShown] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const toggle = () => {
    const start = field.current?.selectionStart ?? null;
    const end = field.current?.selectionEnd ?? null;
    flushSync(() => setShown((current) => !current));
    // After a click changes a focused input's type, Chromium moves the caret to the start unless
    // the new type is laid out before the selection is restored.
    field.current?.getBoundingClientRect();
    field.current?.setSelectionRange(start, end);
  };
  return (
    <div
      className={cn(
        ACCESS_LINE,
        "flex min-h-11 cursor-text items-center gap-3 px-4 py-2 has-[input:focus-visible]:bg-foreground/2",
      )}
    >
      <label dir={input.labelDirection} htmlFor={props.id} className={ACCESS_LABEL}>
        {input.label}
      </label>
      <input
        ref={field}
        id={props.id}
        // A CSS-masked text field still exposes its value to screen readers.
        type={input.secret && !shown ? "password" : "text"}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        data-1p-ignore
        data-lpignore="true"
        data-bwignore
        placeholder={input.placeholder}
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.describedBy}
        onChange={(event) => props.onChange(event.currentTarget.value)}
        className={VALUE}
      />
      {input.secret ? (
        <span className="-mr-1.5 flex">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost-muted"
            aria-label={gt`Show ${{ label: input.label }}`}
            aria-pressed={shown}
            disabled={props.disabled}
            // Keep focus, and the caret, in the input.
            onMouseDown={(event) => event.preventDefault()}
            onClick={toggle}
          >
            {shown ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
          </Button>
        </span>
      ) : null}
    </div>
  );
}

const BOXES = Array.from({ length: CODE_LENGTH }, (_, index) => index);

function Digits(props: {
  readonly id: string;
  readonly labelledBy: string;
  readonly describedBy: string | undefined;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (digits: string) => void;
}) {
  const { value } = props;
  return (
    <div dir="ltr" className="group/digits relative flex items-center gap-2">
      {BOXES.map((index) => (
        <span
          key={index}
          aria-hidden
          className={cn(
            "flex h-14 min-w-0 flex-1 items-center justify-center rounded-xl bg-foreground/3 text-2xl font-medium tabular-nums inset-ring inset-ring-foreground/8 dark:bg-white/5 dark:inset-ring-white/12",
            index === CODE_LENGTH / 2 && "ml-3",
            index === Math.min(value.length, CODE_LENGTH - 1) &&
              "group-focus-within/digits:bg-card group-focus-within/digits:inset-ring-2 group-focus-within/digits:inset-ring-ring/70 dark:group-focus-within/digits:inset-ring-ring",
          )}
        >
          {value[index]}
        </span>
      ))}
      <input
        id={props.id}
        aria-labelledby={props.labelledBy}
        aria-describedby={props.describedBy}
        inputMode="numeric"
        autoComplete="one-time-code"
        data-1p-ignore
        value={value}
        disabled={props.disabled}
        onChange={(event) => props.onChange(accessDigits(event.currentTarget.value))}
        className="absolute inset-0 size-full cursor-text opacity-0"
      />
    </div>
  );
}

function CardSnooze(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly revision: number;
  readonly disabled: boolean;
}) {
  const { environmentId, item } = props;
  const gt = useGT();
  const m = useMessages();
  const run = useOrchestrationCommand(threadEnvironment.snoozeUserInput);
  const [pending, setPending] = useState(false);
  const minute = `${useNowMinute()}Z`;
  const disabled = props.disabled || pending;
  const snooze = async (snoozedUntil: string | null) => {
    setPending(true);
    const result = await run({
      environmentId,
      input: {
        threadId: item.threadId,
        requestId: RuntimeRequestId.make(item.id),
        revision: props.revision,
        snoozedUntil,
      },
    }).finally(() => setPending(false));
    if (result._tag === "Success") void refreshForkInbox(environmentId);
  };
  const until = item.forkSnoozedUntil;
  if (until && Date.parse(until) > Date.parse(minute))
    return (
      <span className="flex shrink-0 items-center gap-1.5 pl-2 text-sm text-muted-foreground tabular-nums">
        <ClockIcon aria-hidden className="size-3.5" />
        {snoozeWakeLabel(until, { now: minute }, m)}
        <Button
          type="button"
          size="sm"
          variant="ghost-muted"
          aria-label={gt({ context: "verb, end a snooze now" })`Wake`}
          disabled={disabled}
          onClick={() => void snooze(null)}
        >
          <AlarmClockOffIcon aria-hidden />
          <span className="@max-md/access:hidden">
            <T context="verb, end a snooze now">Wake</T>
          </span>
        </Button>
      </span>
    );
  const menu = { environmentId, disabled, snooze, size: "sm" as const, endless: true };
  return (
    <>
      <span className="contents @max-md/access:hidden">
        <SnoozeMenu {...menu} />
      </span>
      <span className="hidden @max-md/access:contents">
        <SnoozeMenu {...menu} compact />
      </span>
    </>
  );
}
