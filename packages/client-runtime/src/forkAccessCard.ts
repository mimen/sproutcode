// What an access card shows and what it answers with. Every client draws this and nothing else.
import {
  ACCESS_SAVE_IN,
  ACCESS_USE_ONCE,
  accessPlaces,
  type ForkAccessAct,
  type ForkAccessChoices,
} from "@t3tools/contracts/forkAccessCard";
import type { SecretRequestAnswerInput } from "@t3tools/contracts/secretRequest";
import { mSource, msg } from "gt-i18n";
import type { M } from "gt-i18n";

import {
  secretRequestAnswerInput,
  secretRequestInputs,
  type SecretRequestInput,
  type SecretRequestItem,
  secretRequestLink,
  type SecretRequestReply,
} from "./secretRequest.ts";

const PRODUCTS = [
  ["1password", /1password|onepassword/],
  ["gmail", /gmail/],
  ["google", /google/],
  ["github", /github/],
  ["slack", /slack/],
  ["linear", /\blinear\b/],
  ["openai", /openai|chatgpt|codex/],
  ["anthropic", /anthropic|claude/],
  ["apple", /\bapple\b|icloud/],
] as const;
const THINGS = [
  ["screen-recording", /screen.?recording/],
  ["accessibility", /accessibility/],
  ["terminal", /terminal/],
  ["card", /\bcard\b|passport|licen[cs]e/],
  ["computer", /computer|laptop|server|\b(?:mac|macbook|imac|pc)\b/],
] as const;
export type AccessIcon =
  | (typeof PRODUCTS)[number][0]
  | (typeof THINGS)[number][0]
  | "globe"
  | "key";

const known = (text: string): AccessIcon | undefined =>
  [...PRODUCTS, ...THINGS].find(([, pattern]) => pattern.test(text.toLowerCase()))?.[0];

/** What a sign-in command is for, when its words name a product the app has the logo of. */
const PRODUCT_NAMES: Partial<Record<AccessIcon, string>> = {
  "1password": "1Password",
  gmail: "Gmail",
  google: "Google",
  github: "GitHub",
  slack: "Slack",
  linear: "Linear",
  openai: "OpenAI",
  anthropic: "Anthropic",
  apple: "Apple",
};
export function accessProduct(text: string) {
  const icon = known(text);
  const name = icon && PRODUCT_NAMES[icon];
  return icon && name ? { icon, name } : undefined;
}

const SITE = /\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i;

/** Why the agent asks. On a card `reason` is the whole card in words, for apps that can't draw one. */
export const accessReason = (item: Pick<SecretRequestItem, "reason" | "forkAccess">) =>
  item.forkAccess?.line ?? item.reason;

/** A product's own logo where the app has it, never a stand-in that looks like one. */
export const accessIcon = ({
  label,
  reason,
  url,
  forkAccess: access,
}: Pick<SecretRequestItem, "label" | "reason" | "url" | "forkAccess">): AccessIcon =>
  (access?.icon && known(access.icon)) ||
  known(`${label} ${url ?? ""}`) ||
  (access && (access.enter === "none" || url || SITE.test(access.line ?? reason))
    ? "globe"
    : "key");

export interface AccessOption {
  readonly value: string;
  readonly label: string;
}
export interface AccessRow {
  /** Names the choice in the answer. */
  readonly key: string;
  readonly label: string;
  readonly value: string;
  /** Left out where there is nothing to choose. */
  readonly options?: ReadonlyArray<AccessOption>;
}
export interface AccessView {
  readonly icon: AccessIcon;
  readonly name: string;
  readonly line: string;
  /** The line is a whole explanation rather than an account, so it must not be cut. */
  readonly longLine: boolean;
  readonly where?: string | undefined;
  readonly link?: { readonly label: string; readonly href: string } | undefined;
  readonly inputs: ReadonlyArray<SecretRequestInput>;
  /** The one input takes six digits and answers on the last. */
  readonly code: boolean;
  readonly heading?: string | undefined;
  readonly number?: string | undefined;
  /** Epoch milliseconds, while it still runs. */
  readonly expiresAt?: number | undefined;
  readonly rows: ReadonlyArray<AccessRow>;
  readonly error?: string | undefined;
  /** Missing while something else has to finish. */
  readonly button?:
    | {
        readonly label: string;
        readonly opens: boolean;
        readonly href?: string | undefined;
        readonly act: "save" | "press" | "again";
      }
    | undefined;
  readonly waiting?: string | undefined;
  readonly vault: boolean;
  /** Something that runs out can't be put off. */
  readonly snooze: boolean;
}

export const CODE_LENGTH = 6;

/** The times at which the card changes by itself: when it runs out, and when it stops waiting. */
export function accessDeadlines({
  forkAccess: access,
}: Pick<SecretRequestItem, "forkAccess">): readonly [number | null, number | null] {
  return [
    access?.expiresAt === undefined ? null : Date.parse(access.expiresAt),
    access?.waiting === undefined ? null : Date.parse(access.waiting.until),
  ];
}

/** The time as far as the card cares, for clients that only learn when a deadline passes. */
export const accessNow = (
  deadlines: readonly [number | null, number | null],
  passed: readonly [boolean, boolean],
) =>
  Math.max(
    0,
    ...deadlines.filter((at, index) => at !== null && passed[index] === true).map(Number),
  );

export function accessView(item: SecretRequestItem, nowMs: number, m: M = mSource): AccessView {
  const access = item.forkAccess;
  const line = accessReason(item);
  const enter = access?.enter ?? "value";
  const link = secretRequestLink({ url: item.url, reason: line });
  const expiresAt = access?.expiresAt === undefined ? undefined : Date.parse(access.expiresAt);
  const waits = access?.waiting;
  // A code that was sent in time is no longer running out.
  const sent = access?.handed === true && waits !== undefined;
  const expired = !sent && expiresAt !== undefined && expiresAt <= nowMs;
  const waiting = waits !== undefined && !expired && Date.parse(waits.until) > nowMs;
  const stopped = access?.released === true || (waits !== undefined && !waiting && !expired);
  const inputs =
    waiting || expired || enter === "none"
      ? []
      : secretRequestInputs(item, m).map((input) => ({
          ...input,
          label: item.fields ? input.label : (access?.valueLabel ?? m(msg("Secret"))),
          placeholder:
            (item.fields ? input.placeholder : item.placeholder) || m(msg("Type or paste")),
        }));
  const once = m(msg("Nowhere, use it once"));
  // Where to save a value goes with its field.
  const places = access && (enter === "none" || inputs.length > 0) ? accessPlaces(access) : [];
  const options = (values: ReadonlyArray<string>) =>
    values.map((value) => ({ value, label: value }));
  const row = (key: string, label: string, choices: ReadonlyArray<AccessOption>): AccessRow => ({
    key,
    label,
    value: choices[0]?.label ?? "",
    ...(choices.length > 1 ? { options: choices } : {}),
  });
  const show = expired || stopped || sent ? undefined : access?.show;
  const rows =
    show && enter !== "code"
      ? []
      : [
          ...(access?.rows ?? []).map((asked) =>
            asked.options
              ? row(asked.label, asked.label, options(asked.options))
              : { key: asked.label, label: asked.label, value: asked.value ?? "" },
          ),
          ...(places.length > 0
            ? [
                row(
                  ACCESS_SAVE_IN,
                  m(msg("Save in")),
                  places.map((place) => ({
                    value: place,
                    label: place === ACCESS_USE_ONCE ? once : place,
                  })),
                ),
              ]
            : []),
        ];
  const opens = enter === "none" && (access?.opens ?? access?.button === undefined);
  const askAgain = {
    label: m(msg("Ask again")),
    opens: false,
    act: "again" as const,
  };
  const button = waiting
    ? undefined
    : expired
      ? askAgain
      : enter !== "none"
        ? {
            label: access?.button ?? (enter === "code" ? m(msg("Submit")) : m(msg("Continue"))),
            opens: false,
            act: "save" as const,
          }
        : stopped && access?.button === undefined
          ? askAgain
          : {
              label:
                access?.button ??
                m(msg({ context: "verb, opens the page or app an agent needs" })`Open`),
              opens,
              ...(opens && link ? { href: link.href } : {}),
              act: "press" as const,
            };
  return {
    icon: accessIcon(item),
    name: item.label,
    line,
    longLine: access === undefined || line.length > 60,
    where: access?.where,
    // Without its button, a card still has to lead to the page its code belongs to.
    link:
      link && (!opens || !button)
        ? { label: access?.linkLabel ?? link.host, href: link.href }
        : undefined,
    inputs,
    code: enter === "code",
    heading:
      show?.label ?? (enter === "code" && inputs.length > 0 ? m(msg("6-digit code")) : undefined),
    number: show?.number,
    expiresAt: expired || sent ? undefined : expiresAt,
    rows,
    error:
      access?.error ??
      (expired
        ? m(msg("Time ran out."))
        : stopped
          ? m(msg("This stopped before it finished."))
          : undefined),
    button,
    waiting: waiting
      ? (waits.text ??
        (waits.vault ? m(msg("Looking in 1Password")) : m(msg("The agent is working on it"))))
      : undefined,
    vault: access?.vault === true && !waiting && !expired,
    snooze: !accessRunsOut(item, nowMs),
  };
}

/** Whether something on the card is running out, so it can't be put off. */
export const accessRunsOut = (item: Pick<SecretRequestItem, "forkAccess">, nowMs: number) =>
  item.forkAccess?.expiresAt !== undefined && Date.parse(item.forkAccess.expiresAt) > nowMs;

/** "4:10", for what is left of a code or a prompt. */
export function accessTimeLeft(expiresAt: number, nowMs: number) {
  const seconds = Math.max(0, Math.ceil((expiresAt - nowMs) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Null while a value is missing. */
export function accessAnswer(
  item: SecretRequestItem,
  reply: SecretRequestReply | { readonly type: ForkAccessAct["act"] },
  choices: ForkAccessChoices,
): SecretRequestAnswerInput | null {
  const carries =
    reply.type === "save" || reply.type === "reference" || reply.type === "decline"
      ? reply
      : undefined;
  const input: SecretRequestAnswerInput | null = carries
    ? secretRequestAnswerInput(item, carries)
    : {
        threadId: item.threadId,
        turnItemId: item.id,
        ...(item.forkRevision === undefined ? {} : { forkRevision: item.forkRevision }),
        answer: { type: "act", act: (reply as { type: ForkAccessAct["act"] }).type },
      };
  return input && reply.type !== "decline" && Object.keys(choices).length > 0
    ? { ...input, forkChoices: choices }
    : input;
}

/** The digits of what was typed or pasted, as far as they fit. */
export const accessDigits = (text: string) => text.replace(/\D/g, "").slice(0, CODE_LENGTH);

/**
 * Whether the agent got a value and never said how it went, or has kept it for too long. That is
 * neither done nor a reason to ask for the value again.
 */
export const accessUnconfirmed = (
  { forkAccess: access, secretStatus }: Pick<SecretRequestItem, "forkAccess" | "secretStatus">,
  nowMs: number,
) =>
  secretStatus === "cancelled"
    ? access?.unconfirmed === true
    : secretStatus === "pending" &&
      access?.handed === true &&
      access.waiting !== undefined &&
      Date.parse(access.waiting.until) <= nowMs;

/** How a closed card reads after its name. */
export const accessDone = (
  item: Pick<SecretRequestItem, "forkAccess">,
  otherwise: string,
  m: M = mSource,
) =>
  item.forkAccess?.unconfirmed || item.forkAccess?.waiting
    ? m(msg("Sent, not confirmed"))
    : (item.forkAccess?.done ?? otherwise);

/** Whether a prepared command signs in somewhere. Its button then says so. */
export const accessSignsIn = (title: string, command: string) =>
  /\b(?:sign(?:ing)?[ -]?in|log(?:ging)?[ -]?in|login|auth(?:enticate|orize)?|connect)\b/i.test(
    `${title} ${command}`,
  );
