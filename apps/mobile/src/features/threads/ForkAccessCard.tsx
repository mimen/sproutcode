// fork: access-card. What an agent asked for with request_secret: a value, a code or a press.
import {
  accessAnswer,
  accessDeadlines,
  accessDigits,
  accessDone,
  accessIcon,
  accessNow,
  accessUnconfirmed,
  accessView,
  CODE_LENGTH,
} from "@t3tools/client-runtime/fork-access-card";
import {
  configuredSecretSources,
  secretRequestDisplay,
  secretRequestFailureMessage,
  type SecretRequestItem,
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
import type { ServerSettings } from "@t3tools/contracts/settings";
import { useGT, useMessages } from "gt-react-native";
import {
  type ComponentProps,
  type ComponentRef,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { TextInput, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import {
  AppText,
  AppTextInput,
  PLAIN_INPUT_CLASS_NAME,
  PLAIN_INPUT_LINE_STYLE,
} from "../../components/ui/AppText";
import { useOnScreen } from "../../components/ui/forkSecretReveal";
import { SecretTextInput } from "../../components/ui/SecretTextInput";
import type { SecretTextInputHandle } from "../../components/ui/SecretTextInput.types";
import { useDeadlinePassed } from "../../lib/clock";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { refreshForkWaiting } from "../../state/fork-inbox";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useForkFieldInView } from "../../state/use-fork-field-in-view";
import { useAtomCommand } from "../../state/use-atom-command";
import { InboxItemActionHint } from "../inbox/InboxItemAction";
import {
  AccessButton,
  AccessFact,
  AccessFrame,
  AccessLabelled,
  AccessLogo,
  AccessQuietButton,
  AccessRowButton,
  AccessShow,
  AccessSnooze,
  AccessWaiting,
  useAccessStacked,
} from "./ForkAccessFrame";
import { AccessFieldInSight, AccessOnComposer, useAccessFocus } from "./ForkAccessScroll";
import { SecretRequestCard } from "./SecretRequestCard";
import { useThreadListNow } from "./use-thread-list-now";
import { useStableCallback } from "../../lib/useStableCallback";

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

export function ForkAccessCard(
  props: Omit<ComponentProps<typeof SecretRequestCard>, "forkPage"> & {
    /** An Inbox page, which has its own snooze and moves on once nothing is left to do here. */
    readonly onPage?: () => void;
    /** Words wait in the page's reply box, which would be left behind. */
    readonly held?: boolean;
  },
) {
  const m = useMessages();
  const { item, visibility } = props.projectedItem;
  if (item.type !== "secret_request") return null;
  const local =
    props.projectedItem.sourceThreadId === props.threadId && item.threadId === props.threadId;
  const display = secretRequestDisplay(item, local ? visibility : "inherited", m);
  if (display.kind === "pending-elsewhere") return <SecretRequestCard {...props} />;
  if (display.kind === "pending")
    return (
      <LocalCard
        environmentId={props.environmentId}
        item={item}
        onPage={props.onPage}
        held={props.held === true}
      />
    );
  if (!item.forkAccess) return <SecretRequestCard {...props} />;
  return (
    <ClosedCard
      environmentId={props.environmentId}
      item={item}
      local={local && visibility === "local"}
      saved={display.outcome === "saved"}
      label={display.label}
    />
  );
}

type Local = {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
};

function LocalCard(
  props: Local & { readonly onPage: (() => void) | undefined; readonly held: boolean },
) {
  const deadlines = accessDeadlines(props.item);
  const passed = [useDeadlinePassed(deadlines[0]), useDeadlinePassed(deadlines[1])] as const;
  return accessUnconfirmed(props.item, accessNow(deadlines, passed)) ? (
    <ClosedCard {...props} local saved={false} label="" />
  ) : (
    <OpenCard {...props} />
  );
}

function ClosedCard({
  environmentId,
  item,
  ...props
}: Local & { readonly local: boolean; readonly saved: boolean; readonly label: string }) {
  const m = useMessages();
  const gt = useGT();
  const answer = useAtomCommand(serverEnvironment.answerSecretRequest, {
    label: "reopen secret request",
    reportFailure: false,
    reportDefect: false,
  });
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const unconfirmed = item.forkAccess?.unconfirmed === true || item.secretStatus === "pending";
  const reopen = async () => {
    const input = accessAnswer(item, { type: "reopen" }, {});
    if (!input || pending) return;
    setPending(true);
    setFailure(null);
    const result = await answer({ environmentId, input }).finally(() => setPending(false));
    if (result._tag === "Success") refreshForkWaiting(environmentId);
    else if (!isAtomCommandInterrupted(result))
      setFailure(secretRequestFailureMessage(squashAtomCommandFailure(result), m));
  };
  return (
    <View className="mb-3 rounded-2xl border border-border bg-card px-3.5 py-1">
      <View className="min-h-11 flex-row items-center gap-2.5">
        <AccessLogo icon={accessIcon(item)} size={16} />
        <AppText
          className="min-w-0 flex-1 font-t3-medium text-sm text-foreground"
          numberOfLines={1}
        >
          {item.label}
        </AppText>
        {props.saved ? (
          <SymbolView
            name="checkmark.circle"
            size={14}
            tintColorClassName="accent-foreground-muted"
          />
        ) : null}
        <AppText className="max-w-[60%] text-sm text-foreground-muted" numberOfLines={1}>
          {accessDone(item, props.saved ? gt`Done` : props.label, m)}
        </AppText>
        {unconfirmed && props.local ? (
          <AccessQuietButton
            label={gt`Try again`}
            disabled={pending || !canOperate}
            onPress={() => void reopen()}
          />
        ) : null}
      </View>
      {failure ? (
        <AppText accessibilityRole="alert" className="pb-2 text-sm text-danger-foreground">
          {failure}
        </AppText>
      ) : null}
    </View>
  );
}

const NO_PROVIDERS: ServerSettings["secretProviders"] = {};
const TYPED = "typed";

function OpenCard({
  environmentId,
  item,
  onPage,
  held,
}: {
  readonly held: boolean;
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly onPage: (() => void) | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const quiet = { reportFailure: false, reportDefect: false };
  // The failure cause holds the request; keep it out of the console.
  const answer = useAtomCommand(serverEnvironment.answerSecretRequest, {
    label: "answer secret request",
    ...quiet,
  });
  const putOff = useAtomCommand(threadEnvironment.snoozeUserInput, quiet);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const deadlines = accessDeadlines(item);
  const passed = [useDeadlinePassed(deadlines[0]), useDeadlinePassed(deadlines[1])] as const;
  const view = accessView(item, accessNow(deadlines, passed), m);
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [picks, setPicks] = useState<Readonly<Record<string, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Submit then a tap can both run before a re-render; this guard is synchronous.
  const inFlight = useRef(false);
  const fields = useRef<Array<SecretTextInputHandle | null>>([]);
  const config = serverEnvironment.configValueAtom(environmentId);
  const supported = useAtomValue(
    config,
    (value) => hasFeatureFlag(value, "secretProviders") && value?.secretRequestReferences === true,
  );
  const providers = useAtomValue(
    config,
    (value) => value?.settings.secretProviders ?? NO_PROVIDERS,
  );
  const canRefer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const sources =
    supported && canRefer && view.inputs.length === 1 && !item.fields && !view.code
      ? configuredSecretSources(providers, m)
      : [];
  const [sourceId, setSourceId] = useState(TYPED);
  const [reference, setReference] = useState("");
  const source = sources.find((candidate) => candidate.id === sourceId);
  const disabled = submitting || !canOperate;
  const until = item.forkSnoozedUntil ?? null;
  const now = useThreadListNow([{ snoozedUntil: until }]);
  const snoozed = until !== null && Date.parse(until) > Date.parse(now);
  const stacked = useAccessStacked();
  // In a thread the composer goes while someone types, which a card that fits does not need.
  const isOnComposer = use(AccessOnComposer);
  const focusFirst = useStableCallback(() => fields.current[0]?.focus());
  useAccessFocus(disabled || view.inputs.length === 0 || source ? null : focusFirst);
  const inView = (field: ReactNode) =>
    isOnComposer ? (
      <AccessFieldInSight>{field}</AccessFieldInSight>
    ) : stacked || onPage ? (
      <KeepInView threadKey={scopedThreadKey(environmentId, item.threadId)} cardId={item.id}>
        {field}
      </KeepInView>
    ) : (
      field
    );

  const fill = useEffectEvent((value: string) => {
    if (inFlight.current || source || view.code) return false;
    const input = view.inputs.find(
      (candidate) => candidate.secret && !secretRequestValue(values, candidate.key).trim(),
    );
    if (!input) return false;
    setFailure(null);
    setValues((current) => ({ ...current, [input.key]: value }));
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
    // iOS offers to save a masked field that leaves the screen with text in it as a login
    // password, so the card is emptied before it closes; a failed answer puts the values back.
    const typed = reply.type === "save" ? reply.values : values;
    setValues({});
    const result = await answer({ environmentId, input }).finally(() => {
      inFlight.current = false;
      setSubmitting(false);
    });
    if (result._tag === "Success") {
      refreshForkWaiting(environmentId);
      setReference("");
      setPicks({});
      // A card that stays open shows what its agent does next, right here.
      if (reply.type === "decline" || !item.forkAccess) onPage?.();
      return;
    }
    // Six filled boxes would only be sent again, so a code starts over.
    if (!view.code) setValues(typed);
    if (!isAtomCommandInterrupted(result))
      setFailure(secretRequestFailureMessage(squashAtomCommandFailure(result), m));
  };

  const press = (typed = values) => {
    const { button } = view;
    if (!button || disabled || held) return;
    if (button.act !== "save") {
      if (button.href) void tryOpenExternalUrl(button.href, "secret-request");
      void send({ type: button.act });
    } else if (source) {
      if (secretRequestReference(source, reference) === undefined)
        setFailure(source.invalidReferenceMessage);
      else void send({ type: "reference", source, reference });
    } else {
      const empty = view.inputs.findIndex(
        (input) => !input.optional && !secretRequestValue(typed, input.key).trim(),
      );
      if (empty !== -1 || (view.code && (typed[""] ?? "").length < CODE_LENGTH))
        fields.current[Math.max(empty, 0)]?.focus();
      else void send({ type: "save", values: typed });
    }
  };

  const ready =
    view.button?.act !== "save" ||
    (source
      ? reference.trim() !== ""
      : (!view.code || (values[""] ?? "").length === CODE_LENGTH) &&
        accessAnswer(item, { type: "save", values }, {}) !== null);

  return (
    <AccessFrame
      icon={<AccessLogo icon={view.icon} size={32} />}
      name={view.name}
      line={view.line}
      longLine={view.longLine}
      where={view.where}
      link={view.link}
      error={failure ?? view.error}
      beneath={
        held ? (
          <View className="pt-1.5">
            <InboxItemActionHint lead="off" />
          </View>
        ) : null
      }
      start={
        view.snooze && !onPage && item.forkRevision !== undefined ? (
          <AccessSnooze
            snoozed={snoozed}
            disabled={disabled}
            onSnooze={(snoozedUntil) =>
              void putOff({
                environmentId,
                input: {
                  threadId: item.threadId,
                  requestId: RuntimeRequestId.make(item.id),
                  revision: item.forkRevision!,
                  snoozedUntil,
                },
              }).then(() => refreshForkWaiting(environmentId))
            }
          />
        ) : null
      }
      above={
        view.vault ? (
          <AccessRowButton
            label={gt`It’s in 1Password`}
            icon="1password"
            disabled={disabled || held}
            onPress={() => void send({ type: "vault" })}
          />
        ) : null
      }
      end={
        <>
          <AccessQuietButton
            label={gt({ context: "verb, refuses the secret request" })`Decline`}
            disabled={disabled}
            onPress={() => void send({ type: "decline" })}
          />
          {view.button ? (
            <AccessButton
              label={view.button.label}
              opens={view.button.opens}
              disabled={disabled || held || !ready}
              onPress={() => press()}
            />
          ) : (
            <AccessWaiting>{view.waiting}</AccessWaiting>
          )}
        </>
      }
    >
      {view.heading !== undefined ? (
        <AccessShow heading={view.heading} number={view.number} expiresAt={view.expiresAt}>
          {view.code && view.inputs.length > 0
            ? inView(
                <Digits
                  label={view.heading}
                  value={values[""] ?? ""}
                  disabled={disabled}
                  onMount={(handle) => {
                    fields.current[0] = handle;
                  }}
                  onChange={(digits) => {
                    setFailure(null);
                    setValues({ "": digits });
                    if (digits.length === CODE_LENGTH) press({ "": digits });
                  }}
                />,
              )
            : null}
        </AccessShow>
      ) : null}
      {view.code
        ? null
        : view.inputs.map((input, index) => {
            const last = index === view.inputs.length - 1;
            return (
              <AccessLabelled key={input.key} label={input.label}>
                {inView(
                  source ? (
                    <AppTextInput
                      accessibilityLabel={input.label}
                      className={PLAIN_INPUT_CLASS_NAME}
                      style={PLAIN_INPUT_LINE_STYLE}
                      placeholder={source.referencePlaceholder}
                      value={reference}
                      onChangeText={(next) => {
                        setReference(next);
                        setFailure(null);
                      }}
                      editable={!disabled}
                      autoCorrect={false}
                      autoCapitalize="none"
                      autoComplete="off"
                      spellCheck={false}
                      returnKeyType="done"
                      onSubmitEditing={() => press()}
                    />
                  ) : (
                    <SecretTextInput
                      plain
                      accessibilityLabel={input.label}
                      secret={input.secret}
                      onMount={(handle) => {
                        fields.current[index] = handle;
                      }}
                      placeholder={input.placeholder}
                      value={secretRequestValue(values, input.key)}
                      onChangeText={(value) =>
                        setValues((current) => ({ ...current, [input.key]: value }))
                      }
                      editable={!disabled}
                      returnKeyType={last ? "done" : "next"}
                      onSubmitEditing={(value) =>
                        last
                          ? press({ ...values, [input.key]: value })
                          : fields.current[index + 1]?.focus()
                      }
                    />
                  ),
                )}
              </AccessLabelled>
            );
          })}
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
  );
}

/** With large text the card is taller than the space above the keyboard and the reply bar. */
function KeepInView(props: {
  readonly threadKey: string;
  readonly cardId: string;
  readonly children: ReactNode;
}) {
  const field = useRef<ComponentRef<typeof View>>(null);
  const typing = useForkFieldInView(props.threadKey, props.cardId, field);
  return (
    <View ref={field} collapsable={false} onFocus={typing.start} onBlur={typing.stop}>
      {props.children}
    </View>
  );
}

const BOXES = Array.from({ length: CODE_LENGTH }, (_, index) => index);

function Digits(props: {
  readonly label: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly onMount: (handle: SecretTextInputHandle | null) => void;
  readonly onChange: (digits: string) => void;
}) {
  // Taken apart, or the compiler takes all the props for a ref and leaves the card uncompiled.
  const { value, onMount, label, disabled, onChange } = props;
  const onScreen = useOnScreen();
  const [focused, setFocused] = useState(false);
  return (
    <View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="flex-row items-center gap-1.5"
      >
        {BOXES.map((index) => (
          <View
            key={index}
            className={cn(
              "h-14 min-w-0 flex-1 items-center justify-center rounded-xl border border-foreground/35 bg-subtle",
              index === CODE_LENGTH / 2 && "ml-2",
              focused &&
                index === Math.min(value.length, CODE_LENGTH - 1) &&
                "border-2 border-primary bg-card",
            )}
          >
            <AppText
              maxFontSizeMultiplier={1.4}
              className="font-t3-medium text-2xl text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {onScreen ? (value[index] ?? "") : ""}
            </AppText>
          </View>
        ))}
      </View>
      {/* Unseen, but not at 0: iOS would neither read it out nor let a long press on it paste. */}
      <TextInput
        ref={onMount}
        accessibilityLabel={label}
        className="absolute inset-0"
        style={{ opacity: 0.02, color: "transparent" }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        value={value}
        editable={!disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(text) => onChange(accessDigits(text))}
      />
    </View>
  );
}
