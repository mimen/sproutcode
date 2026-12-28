// fork: access-card. apps/mobile's ForkAccessCard: what an agent asked for with request_secret.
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
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { hasFeatureFlag } from "@t3tools/client-runtime/state/server";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { type EnvironmentId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ForkAccessAct } from "@t3tools/contracts/forkAccessCard";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { withTextDirectionMark } from "@t3tools/shared/textDirection";
import { msg } from "gt-i18n";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Text, TextInput, type TextInputRef, View } from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import { openUrl } from "../../platform/native.ts";
import { refreshInbox } from "../../state/forkInbox.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { useDeadlinePassed, useThreadListNow } from "../../state/threadList.ts";
import { threadEnvironment } from "../../state/threads.ts";
import { Icon } from "../../ui/Icon.tsx";
import { useOnScreen } from "../../ui/forkSecretReveal.ts";
import { SecureTextField } from "../../ui/SecureTextField.tsx";
import { useTheme } from "../../ui/theme.ts";
import { confirmAlert } from "../../ui/uikit.ts";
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
} from "./ForkAccessFrame.tsx";
import { RequestOutcome } from "./RequestCards.tsx";

type FillSecret = (value: string, consume: () => void) => boolean;
const pendingRequests = new Map<string, Set<FillSecret>>();

/** A key pasted into the composer answers the newest open card that asks for one value. */
export function fillPendingSecretRequest(
  environmentId: EnvironmentId,
  threadId: string,
  value: string,
  /** Takes the key out of the draft; called only once the user confirms. */
  consume: () => void,
) {
  const requests = pendingRequests.get(`${environmentId}\u0000${threadId}`);
  return requests ? [...requests].reverse().some((fill) => fill(value, consume)) : false;
}

export function ForkAccessCard(props: {
  readonly environmentId: EnvironmentId;
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  /** An Inbox page, which has its own snooze and moves on once nothing is left to do here. */
  readonly onPage?: () => void;
}) {
  const m = useMessages();
  const { item, visibility } = props.projectedItem;
  if (item.type !== "secret_request") return null;
  const local = item.threadId === props.projectedItem.sourceThreadId;
  const display = secretRequestDisplay(item, local ? visibility : "inherited", m);
  if (display.kind === "pending")
    return <LocalCard environmentId={props.environmentId} item={item} onPage={props.onPage} />;
  const saved = display.kind === "answered" && display.outcome === "saved";
  if (display.kind === "pending-elsewhere" || !item.forkAccess)
    return (
      <RequestOutcome
        icon={display.kind === "pending-elsewhere" ? "lock" : saved ? "checkmark" : "minus"}
        label={`${withTextDirectionMark(item.label)}, ${display.label}`}
      />
    );
  return (
    <ClosedCard
      environmentId={props.environmentId}
      item={item}
      local={local && visibility === "local"}
      saved={saved}
      label={display.label}
    />
  );
}

type Local = {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
};

function LocalCard(props: Local & { readonly onPage: (() => void) | undefined }) {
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
  const theme = useTheme();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const unconfirmed = item.forkAccess?.unconfirmed === true || item.secretStatus === "pending";
  const reopen = async () => {
    const input = accessAnswer(item, { type: "reopen" }, {});
    if (!input || pending) return;
    setPending(true);
    setFailure(null);
    const result = await runAtomCommand(
      appAtomRegistry,
      serverEnvironment.answerSecretRequest,
      { environmentId, input },
      quiet,
    );
    setPending(false);
    if (result._tag === "Success") refreshInbox(environmentId);
    else if (!isAtomCommandInterrupted(result))
      setFailure(secretRequestFailureMessage(squashAtomCommandFailure(result), mNow));
  };
  return (
    <View
      layout={{ paddingHorizontal: 14, paddingVertical: 2, borderWidth: 1 }}
      style={{ background: theme.card, cornerRadius: 16, borderColor: theme.border }}
    >
      <View layout={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <AccessLogo icon={accessIcon(item)} size={16} />
        <Text
          fontSize={14}
          fontWeight="medium"
          color={theme.foreground}
          numberOfLines={1}
          layout={{ flex: 1 }}
        >
          {item.label}
        </Text>
        {props.saved ? <Icon name="checkmark" size={13} color={theme.done} /> : null}
        <Text
          fontSize={14}
          color={props.saved ? theme.done : theme.muted}
          numberOfLines={1}
          layout={{ flexShrink: 1 }}
        >
          {accessDone(item, props.saved ? m(msg("Done")) : props.label, m)}
        </Text>
        {unconfirmed && props.local ? (
          <AccessQuietButton
            label={m(msg("Try again"))}
            disabled={pending || !canOperate}
            onPress={() => void reopen()}
          />
        ) : null}
      </View>
      {failure ? (
        <Text fontSize={14} color={theme.danger} numberOfLines={0}>
          {failure}
        </Text>
      ) : null}
    </View>
  );
}

const NO_PROVIDERS: ServerSettings["secretProviders"] = {};
const TYPED = "typed";
const quiet = { reportFailure: false, reportDefect: false } as const;
interface Field {
  readonly clear: () => void;
  readonly focus: () => void;
}

/** What is typed stays in the native fields and a ref, and never becomes React state. */
function OpenCard({
  environmentId,
  item,
  onPage,
}: {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly onPage: (() => void) | undefined;
}) {
  const m = useMessages();
  const theme = useTheme();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const deadlines = accessDeadlines(item);
  const passed = [useDeadlinePassed(deadlines[0]), useDeadlinePassed(deadlines[1])] as const;
  const view = accessView(item, accessNow(deadlines, passed), m);
  const values = useRef<Record<string, string>>({});
  const fields = useRef<Record<string, Field | null>>({});
  const [digits, setDigits] = useState("");
  /** Whether there is enough to send. The values themselves stay out of React. */
  const [filled, setFilled] = useState(false);
  const [picks, setPicks] = useState<Readonly<Record<string, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // A tap can land while an answer is still on its way; this guard is synchronous.
  const inFlight = useRef(false);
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
  const reference = useRef("");
  const source = sources.find((candidate) => candidate.id === sourceId);
  const disabled = submitting || !canOperate;
  const until = item.forkSnoozedUntil ?? null;
  const now = useThreadListNow([{ snoozedUntil: until }]);
  const snoozed = until !== null && Date.parse(until) > Date.parse(now);

  const send = async (reply: SecretRequestReply | { readonly type: ForkAccessAct["act"] }) => {
    const choices = Object.fromEntries(
      view.rows.flatMap((row) => {
        const pick = picks[row.key];
        return row.options?.some(({ value }) => value === pick) ? [[row.key, pick!]] : [];
      }),
    );
    const input = accessAnswer(item, reply, choices);
    if (input === null || inFlight.current || !canOperate) return;
    inFlight.current = true;
    setSubmitting(true);
    setFailure(null);
    const result = await runAtomCommand(
      appAtomRegistry,
      serverEnvironment.answerSecretRequest,
      { environmentId, input },
      // The failure cause holds the request; keep it out of the console.
      quiet,
    );
    inFlight.current = false;
    setSubmitting(false);
    // Six filled boxes would only be sent again, so a code starts over either way.
    if (result._tag === "Success" || view.code) {
      values.current = {};
      reference.current = "";
      setDigits("");
      setFilled(false);
      for (const field of Object.values(fields.current)) field?.clear();
    }
    if (result._tag === "Success") {
      setPicks({});
      refreshInbox(environmentId);
      // A card that stays open shows what its agent does next, right here.
      if (reply.type === "decline" || !item.forkAccess) onPage?.();
    } else if (!isAtomCommandInterrupted(result))
      setFailure(secretRequestFailureMessage(squashAtomCommandFailure(result), mNow));
  };

  const checkFilled = () =>
    setFilled(
      source
        ? reference.current.trim() !== ""
        : (!view.code || (values.current[""] ?? "").length === CODE_LENGTH) &&
            accessAnswer(item, { type: "save", values: values.current }, {}) !== null,
    );
  const ready = view.button?.act !== "save" || filled;
  const press = () => {
    const { button } = view;
    if (!button || disabled) return;
    if (button.act !== "save") {
      if (button.href) openUrl(button.href);
      void send({ type: button.act });
    } else if (source) {
      if (secretRequestReference(source, reference.current) === undefined)
        setFailure(source.invalidReferenceMessage);
      else void send({ type: "reference", source, reference: reference.current });
    } else {
      const empty = view.inputs.find(
        (input) => !input.optional && !secretRequestValue(values.current, input.key).trim(),
      );
      if (empty) fields.current[empty.key]?.focus();
      else if (view.code && (values.current[""] ?? "").length < CODE_LENGTH)
        fields.current[""]?.focus();
      else void send({ type: "save", values: { ...values.current } });
    }
  };

  // The native field can't be filled from here, so a pasted key is confirmed in an alert.
  const fill = useEffectEvent((value: string, consume: () => void) => {
    const [input] = view.inputs;
    if (inFlight.current || source || view.code || view.inputs.length !== 1 || !input) return false;
    void confirmAlert({
      title: withTextDirectionMark(item.label),
      message: view.line,
      confirmTitle: view.button?.label ?? "",
    }).then((confirmed) => {
      if (!confirmed) return;
      consume();
      void send({ type: "save", values: { [input.key]: value } });
    });
    return true;
  });
  const requestKey = `${environmentId}\u0000${item.threadId}`;
  // Registers the mounted request as a paste target for this thread.
  useEffect(() => {
    const requests = pendingRequests.get(requestKey) ?? new Set<FillSecret>();
    const take: FillSecret = (value, consume) => fill(value, consume);
    pendingRequests.set(requestKey, requests.add(take));
    return () => {
      requests.delete(take);
      if (!requests.size) pendingRequests.delete(requestKey);
    };
  }, [requestKey]);

  const plainField = (ref: TextInputRef | null): Field | null =>
    ref && { clear: () => ref.setText(""), focus: () => ref.focus() };

  return (
    <AccessFrame
      icon={<AccessLogo icon={view.icon} size={32} />}
      name={view.name}
      line={view.line}
      longLine={view.longLine}
      where={view.where}
      link={view.link}
      error={failure ?? view.error}
      start={
        view.snooze && !onPage && item.forkRevision !== undefined ? (
          <AccessSnooze
            snoozed={snoozed}
            disabled={disabled}
            onSnooze={(snoozedUntil) =>
              void runAtomCommand(
                appAtomRegistry,
                threadEnvironment.snoozeUserInput,
                {
                  environmentId,
                  input: {
                    threadId: item.threadId,
                    requestId: RuntimeRequestId.make(item.id),
                    revision: item.forkRevision!,
                    snoozedUntil,
                  },
                },
                quiet,
              ).then(() => refreshInbox(environmentId))
            }
          />
        ) : null
      }
      above={
        view.vault ? (
          <AccessRowButton
            label={m(msg("It’s in 1Password"))}
            icon="1password"
            disabled={disabled}
            onPress={() => void send({ type: "vault" })}
          />
        ) : null
      }
      end={
        <>
          <AccessQuietButton
            label={m(msg({ context: "verb, refuses the secret request" })`Decline`)}
            disabled={disabled}
            onPress={() => void send({ type: "decline" })}
          />
          {view.button ? (
            <AccessButton
              label={view.button.label}
              opens={view.button.opens}
              disabled={disabled || !ready}
              onPress={press}
            />
          ) : (
            <AccessWaiting>{view.waiting ?? ""}</AccessWaiting>
          )}
        </>
      }
    >
      {view.heading !== undefined ? (
        <AccessShow heading={view.heading} number={view.number} expiresAt={view.expiresAt}>
          {view.code && view.inputs.length > 0 ? (
            <Digits
              value={digits}
              disabled={disabled}
              onMount={(ref) => {
                fields.current[""] = plainField(ref);
              }}
              onChange={(next) => {
                setFailure(null);
                setDigits(next);
                values.current = { "": next };
                checkFilled();
                if (next.length === CODE_LENGTH) press();
              }}
            />
          ) : null}
        </AccessShow>
      ) : null}
      {view.code
        ? null
        : view.inputs.map((input) => (
            <AccessLabelled key={input.key} label={input.label}>
              {input.secret && !source ? (
                <SecureTextField
                  placeholder={input.placeholder}
                  editable={!disabled}
                  onChangeText={(text) => {
                    values.current[input.key] = text;
                    checkFilled();
                  }}
                  onSubmit={press}
                  onMount={(field) => {
                    fields.current[input.key] = field && {
                      clear: () => field.clear(),
                      focus: () => field.focusField(),
                    };
                  }}
                />
              ) : (
                <TextInput
                  key={source?.id ?? "plain"}
                  ref={(ref) => {
                    fields.current[input.key] = plainField(ref);
                  }}
                  placeholder={source?.referencePlaceholder ?? input.placeholder}
                  onBeforeTextChange={(edit) => (disabled ? edit.text : edit.proposedText)}
                  onTextChanged={({ text }) => {
                    if (source) reference.current = text;
                    else values.current[input.key] = text;
                    checkFilled();
                  }}
                  layout={{ height: 44 }}
                />
              )}
            </AccessLabelled>
          ))}
      {sources.length > 0 ? (
        <AccessFact
          row={{
            key: "source",
            label: m(msg("From")),
            value: "",
            options: [
              { value: TYPED, label: m(msg("Typed here")) },
              ...sources.map(({ id: value, label }) => ({ value, label })),
            ],
          }}
          picked={sourceId}
          disabled={disabled}
          onPick={(value) => {
            setSourceId(value);
            setFailure(null);
            setFilled(false);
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
      {canOperate ? null : (
        <Text
          fontSize={14}
          color={theme.muted}
          layout={{ paddingHorizontal: 16, paddingBottom: 12 }}
        >
          {m(msg("This connection cannot submit answers."))}
        </Text>
      )}
    </AccessFrame>
  );
}

const BOXES = Array.from({ length: CODE_LENGTH }, (_, index) => index);

function Digits(props: {
  readonly value: string;
  readonly disabled: boolean;
  readonly onMount: (ref: TextInputRef | null) => void;
  readonly onChange: (digits: string) => void;
}) {
  const theme = useTheme();
  const { value } = props;
  const onScreen = useOnScreen();
  return (
    <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {BOXES.map((index) => (
        <View
          key={index}
          layout={{
            flex: 1,
            height: 56,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: index === value.length ? 2 : 1,
            marginLeft: index === CODE_LENGTH / 2 ? 8 : 0,
          }}
          style={{
            background: index === value.length ? theme.card : theme.subtle,
            borderColor: index === value.length ? theme.primary : theme.tertiary,
            cornerRadius: 12,
          }}
        >
          <Text fontSize={24} fontWeight="medium" color={theme.foreground}>
            {onScreen ? (value[index] ?? "") : ""}
          </Text>
        </View>
      ))}
      {/* Unseen, but not at 0: iOS would neither read it out nor let a long press on it paste. */}
      <TextInput
        ref={props.onMount}
        onBeforeTextChange={(edit) =>
          props.disabled ? edit.text : accessDigits(edit.proposedText)
        }
        onTextChanged={({ text }) => {
          if (text !== value) props.onChange(accessDigits(text));
        }}
        layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        style={{ opacity: 0.02 }}
      />
    </View>
  );
}
