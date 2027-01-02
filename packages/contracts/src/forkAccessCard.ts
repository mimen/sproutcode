import * as Schema from "effect/Schema";

import { IsoDateTime, TrimmedNonEmptyString } from "./baseSchemas.ts";

const words = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));

const Row = Schema.Struct({
  label: words(24),
  value: Schema.optional(words(160)),
  options: Schema.optional(
    Schema.Array(words(80)).check(Schema.isMinLength(1), Schema.isMaxLength(8)),
  ).annotate({ description: "User picks one. Default first." }),
}).check(
  Schema.makeFilter((row) =>
    (row.value === undefined) !== (row.options === undefined)
      ? true
      : "A row has either value or options.",
  ),
);

/** The "Save in" choice that keeps a value nowhere. */
export const ACCESS_USE_ONCE = "once";
/** The key of the "Save in" choice, which no row label can take. */
export const ACCESS_SAVE_IN = "";

/** The rows and words an agent may fill in. The card owns where they go. */
const asked = {
  enter: Schema.optional(Schema.Literals(["value", "code", "none"])).annotate({
    description: "value (default), code: 6 digits, none: just the button.",
  }),
  valueLabel: Schema.optional(words(24)).annotate({ description: "e.g. Password, Token" }),
  icon: Schema.optional(words(40)).annotate({
    description:
      "computer, card, 1password, screen-recording, accessibility or a product. Default: from label.",
  }),
  where: Schema.optional(words(40)).annotate({ description: "Machine it happens on" }),
  rows: Schema.optional(Schema.Array(Row).check(Schema.isMaxLength(6))).annotate({
    description: "e.g. Allows, Opens, Ends, Ask me on",
  }),
  saveIn: Schema.optional(
    Schema.Array(words(80)).check(Schema.isMinLength(1), Schema.isMaxLength(6)),
  ).annotate({
    description: `Password vaults you checked you can write to, default first. Never a file or folder. None: leave out. "${ACCESS_USE_ONCE}" (use it once) is always offered.`,
  }),
  button: Schema.optional(words(32)).annotate({
    description: "e.g. Sign in, I'm ready, Unlock with Touch ID",
  }),
  opens: Schema.optional(Schema.Boolean).annotate({
    description: "The button opens a page or app: `url` for the user, else you open it on `where`.",
  }),
  linkLabel: Schema.optional(words(24)).annotate({ description: "Names `url`, e.g. Create token" }),
  vault: Schema.optional(Schema.Boolean).annotate({ description: "Adds It's in 1Password" }),
  busy: Schema.optional(words(60)).annotate({
    description: "Shown once pressed, e.g. Testing the password",
  }),
  show: Schema.optional(Schema.Struct({ label: words(120), number: Schema.optional(words(12)) })),
  error: Schema.optional(words(200)),
};

/** Models send "" for nothing, most of all to clear what an earlier change set. */
const clearable = (max: number) => Schema.optional(Schema.String.check(Schema.isMaxLength(max)));

export const ForkAccessAsk = Schema.Struct({
  ...asked,
  error: clearable(200),
  // Not a time: models rarely know what time it is, and a past one would open an expired card.
  expiresIn: Schema.optional(
    Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 24 * 60 * 60 })),
  ).annotate({
    description: "Seconds left. Counts down. Only for something already started.",
  }),
  waiting: clearable(60).annotate({
    description: "What you or the user's phone is doing now. Replaces the button.",
  }),
});
export type ForkAccessAsk = typeof ForkAccessAsk.Type;

/** The ask without the fields that say nothing. */
export const statedAccess = ({ error, waiting, ...look }: ForkAccessAsk): ForkAccessAsk => ({
  ...look,
  ...(error?.trim() ? { error: error.trim() } : {}),
  ...(waiting?.trim() ? { waiting: waiting.trim() } : {}),
});

/** What `request_secret` takes beside upstream's own fields. */
export const ForkAccessInput = {
  requestId: Schema.optional(TrimmedNonEmptyString).annotate({
    description: "Changes that open card, e.g. its next step or an error.",
  }),
  card: Schema.optional(ForkAccessAsk).annotate({
    description:
      "How the card looks. With requestId, error, waiting, show or expiresIn alone keep the rest.",
  }),
};

/** What the card keeps. What follows `asked` is the server's. */
export const ForkAccessCard = Schema.Struct({
  ...asked,
  /** Set by the server's clock from the agent's `expiresIn`. */
  expiresAt: Schema.optional(IsoDateTime),
  /** The agent's line under the name. The item's own `reason` spells the card out for older apps. */
  line: Schema.String,
  /** Something else has to finish. Past `until` the card can be used again whatever happened. */
  waiting: Schema.optional(
    Schema.Struct({
      text: Schema.optional(Schema.String),
      vault: Schema.optional(Schema.Boolean),
      until: IsoDateTime,
    }),
  ),
  /** The agent has a value for what the card asks now, so it must not ask for it again by itself. */
  handed: Schema.optional(Schema.Boolean),
  /** The agent stopped without a result, so the card can be used again. */
  released: Schema.optional(Schema.Boolean),
  /** The agent got a value and stopped without a word. The card is closed until someone reopens it. */
  unconfirmed: Schema.optional(Schema.Boolean),
  done: Schema.optional(Schema.String),
});
export type ForkAccessCard = typeof ForkAccessCard.Type;

/**
 * An answer that carries no value. `again` asks for a new prompt after one ran out. `reopen` lets
 * the user give a value again that was sent and never confirmed, and tells the agent nothing yet.
 */
export const ForkAccessAct = Schema.Struct({
  type: Schema.Literal("act"),
  act: Schema.Literals(["press", "vault", "again", "reopen"]),
});
export type ForkAccessAct = typeof ForkAccessAct.Type;

/** What the user picked, by row label, and `ACCESS_SAVE_IN` for where to save. */
export const ForkAccessChoices = Schema.Record(Schema.String, Schema.String);
export type ForkAccessChoices = typeof ForkAccessChoices.Type;

/** Long enough for real work, short enough that a card whose agent vanished is not stuck. */
export const ACCESS_WAIT_MS = 10 * 60_000;

/** Where a value can be saved. Using it once is always possible, but only when there is a value. */
export const accessPlaces = (card: Pick<ForkAccessCard, "saveIn" | "enter">) =>
  card.saveIn === undefined
    ? []
    : card.enter === "none"
      ? card.saveIn.filter((place) => place !== ACCESS_USE_ONCE)
      : [...new Set([...card.saveIn, ACCESS_USE_ONCE])];

/** Undefined when an answer names a row or an option the card does not offer. */
export function accessChoices(
  card: Pick<ForkAccessCard, "rows" | "saveIn" | "enter">,
  picked: ForkAccessChoices = {},
): ReadonlyArray<readonly [string, string]> | undefined {
  const offered = [
    ...(card.rows ?? []).flatMap((row) => (row.options ? [[row.label, row.options] as const] : [])),
    ...(accessPlaces(card).length > 0 ? [[ACCESS_SAVE_IN, accessPlaces(card)] as const] : []),
  ];
  const names = new Set(offered.map(([label]) => label));
  if (Object.keys(picked).some((label) => !names.has(label))) return undefined;
  const chosen = offered.map(([label, options]) => {
    const choice = Object.hasOwn(picked, label) ? picked[label]! : options[0]!;
    return options.includes(choice) ? ([label, choice] as const) : undefined;
  });
  return chosen.every((choice) => choice !== undefined) ? chosen : undefined;
}

const first = (options: ReadonlyArray<string>, choice: string | undefined) =>
  choice === undefined ? options : [choice, ...options.filter((option) => option !== choice)];

/** The card with what the user picked as its defaults, so a second try starts from there. */
export function withAccessChoices(
  card: ForkAccessCard,
  choices: ReadonlyArray<readonly [string, string]>,
): ForkAccessCard {
  const picked = new Map(choices);
  return {
    ...card,
    ...(card.rows && {
      rows: card.rows.map((row) =>
        row.options ? { ...row, options: first(row.options, picked.get(row.label)) } : row,
      ),
    }),
    ...(card.saveIn && { saveIn: first(card.saveIn, picked.get(ACCESS_SAVE_IN)) }),
  };
}

const TOUCH_UP: ReadonlySet<string> = new Set(["error", "waiting", "show", "expiresIn"]);

/** Whether a change to an open card leaves its rows and fields as they are. */
export const isAccessTouchUp = (card: ForkAccessAsk | undefined) =>
  card !== undefined && Object.keys(card).every((key) => TOUCH_UP.has(key));

/** The card in plain words, for apps that only know a title, a reason and a field. */
export function accessCardProse(line: string, card: ForkAccessAsk) {
  return [
    line,
    ...(card.rows ?? []).flatMap((row) => (row.value ? [`${row.label}: ${row.value}`] : [])),
    card.show && [card.show.label, card.show.number].filter(Boolean).join(": "),
    card.error,
    card.enter === "none" && !card.waiting && "Update the app to answer this here.",
  ]
    .filter(Boolean)
    .join("\n");
}

const PASSWORD = /pass ?(?:word|phrase|code)/i;

/** What a list calls a card. Its own name is only who it is for. */
export function secretCardTitle({
  label,
  fields,
  enter,
  valueLabel,
}: {
  readonly label: string;
  readonly fields?: readonly { readonly name: string; readonly label: string }[] | null | undefined;
  readonly enter?: string | null | undefined;
  readonly valueLabel?: string | null | undefined;
}) {
  if (enter === "none") return `Access to ${label}`;
  if (enter === "code") return `Code for ${label}`;
  if (fields && fields.length > 1)
    return fields.some((field) => PASSWORD.test(`${field.name} ${field.label}`))
      ? `Sign in to ${label}`
      : `Details for ${label}`;
  return valueLabel ? `${valueLabel} for ${label}` : `Enter ${label}`;
}
