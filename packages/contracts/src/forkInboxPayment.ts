import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  ForkPayeeDetails,
  ForkTaskPayment,
  hasFullAccount,
  hasFullCard,
  hasNamedAccount,
} from "./forkTaskPayment.ts";

/**
 * Fork: a payment its bot makes once the user says yes. T3 writes the answer that pays from the
 * payment itself, so the amount the user agrees to is always the one that is saved.
 */

/**
 * Said once, on asking. Every agent carries this on every turn, so it holds only what a model gets
 * wrong without it: left as free text, `payeeDetails` came back as a sentence about the payee.
 * `readForkInboxPayment` checks the rest.
 */
export const ForkInboxPaymentInputField = Schema.optional(
  Schema.Struct({
    payee: Schema.String,
    amount: Schema.String,
    currency: Schema.String,
    for: Schema.String,
    method: Schema.String,
    to: Schema.optional(Schema.String),
    payeeDetails: ForkPayeeDetails,
    payeeNote: Schema.optional(Schema.String),
  }),
).annotate({
  description:
    "For category payment, also a refund, transfer or deposit. amount 462.50, currency USD, payeeNote unless known. T3 adds the answer that pays. options: the others.",
});
/** A revision takes the same fields. */
export const ForkInboxPaymentRevisionField = Schema.optional(
  Schema.Record(Schema.String, Schema.String),
);
export const ForkInboxAmountField = Schema.optional(Schema.String).annotate({
  description:
    "Only where no money moves: the one figure a category money question is about, as 850.00 USD, +200 USD or 6 hours.",
});

const decodePayment = Schema.decodeUnknownOption(ForkTaskPayment);
const FIELDS = new Set(Object.keys(ForkTaskPayment.fields));

/** The payment a bot passed, or in words what is wrong with it. */
export function readForkInboxPayment(
  given: Readonly<Record<string, string | undefined>>,
): ForkTaskPayment | string {
  const unknown = Object.keys(given).filter((name) => !FIELDS.has(name));
  if (unknown.length) return `payment has no ${unknown.join(" or ")}.`;
  const stated = Object.fromEntries(
    Object.entries(given)
      .map(([name, value]) => [name, value?.trim()])
      .filter(([, value]) => value),
  );
  // "PayPal to ada@example.com" names two things, and only the first is how it is paid.
  const [, way, where] =
    /^([^@\d(:,]+?)\s*(?:[(:,]|\bto\b)\s*(\S*[@\d].*?)\)?$/i.exec(stated.method ?? "") ?? [];
  const payment = Option.getOrUndefined(
    decodePayment({
      ...stated,
      ...(way ? { method: way, to: stated.to ?? where } : {}),
      ...(stated.amount ? { amount: stated.amount.replace(/^\$|,(?=\d{3}\b)/g, "") } : {}),
      ...(stated.currency ? { currency: stated.currency.toUpperCase() } : {}),
    }),
  );
  if (!payment)
    return "payment needs payee, amount as 462.50, currency as USD, for, method, and payeeDetails as known, new or changed.";
  const { payee, method, to = "", payeeNote = "" } = payment;
  const texts = [payee, payment.for];
  if (
    [method, to, payeeNote].some(hasFullAccount) ||
    texts.some(hasFullCard) ||
    texts.some(hasNamedAccount)
  )
    return "Leave out the full card or account number. The last four digits are enough.";
  // The list of requests shows these, and never where the money goes.
  if (/[@\d]/.test(method))
    return "method is only the way to pay, such as Zelle. Put the rest in to.";
  if (texts.some((text) => /\S@\S/.test(text)))
    return "Put an email address or handle in to, not in payee or for.";
  if (payment.payeeDetails !== "known" && !payeeNote)
    return "Say in payeeNote what is new, where earlier payments went, and how the new details arrived.";
  return payment;
}

/** "$462.50", and "$1,250" without empty cents. In English, as the bot reads it. */
const forkPaymentFigure = ({ amount, currency }: Pick<ForkTaskPayment, "amount" | "currency">) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    ...(Number.isInteger(Number(amount)) ? { maximumFractionDigits: 0 } : {}),
  }).format(Number(amount));

const forkPayLabel = (payment: Pick<ForkTaskPayment, "amount" | "currency">) =>
  `Pay ${forkPaymentFigure(payment)} now`;

interface PayOption {
  readonly label: string;
  readonly description: string;
}
const FIGURE = /(?:[$€£]\s?|\b[A-Z]{3}\s)\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?[A-Z]{3}\b/g;

/**
 * The answers a payment offers: the one that pays, written here, and its bot's own. Where the money
 * goes somewhere new to them, asking the payee comes first. Null when the bot's name another amount.
 */
export function forkPayOptions(
  payment: ForkTaskPayment,
  given: ReadonlyArray<PayOption>,
): ReadonlyArray<PayOption> | null {
  const isAmount = (figure: string) =>
    Number(figure.replace(/[^\d.]/g, "")) === Number(payment.amount);
  if (given.some(({ label }) => label.match(FIGURE)?.some((figure) => !isAmount(figure))))
    return null;
  const pays = {
    label: forkPayLabel(payment),
    description: `I’ll pay ${payment.payee} with ${payment.method}.`,
  };
  /** The bot's own words for the same yes. */
  const isYes = ({ label }: PayOption) =>
    /^(?:yes\b\W*)?(?:pay(?: (?:it|this|them))?(?: (?:by|with|via))?(?: now)?)?\W*$/i.test(
      [FIGURE, payment.payee, payment.method]
        .reduce<string>((words, known) => words.replace(known, ""), label)
        .replace(/\s+/g, " ")
        .trim(),
    );
  const others = given.filter((option) => option.label !== pays.label && !isYes(option));
  if (payment.payeeDetails !== "changed")
    return [
      pays,
      ...(others.length
        ? others
        : [{ label: "Not yet", description: "I’ll pay nothing and ask what you want changed." }]),
    ];
  return [
    ...(others.length
      ? others
      : [
          {
            label: "Ask the payee first",
            description: `I’ll confirm the new details with ${payment.payee} and pay nothing until then.`,
          },
        ]),
    pays,
  ];
}

/** The payment in words, for what shows only a request's text: older apps, chat and search. */
export function forkPaymentLines(payment: ForkTaskPayment): string {
  const { payee, method, to, payeeDetails, payeeNote } = payment;
  const care =
    payeeDetails === "known" ? "" : payeeDetails === "new" ? "New details" : "Changed details";
  return [
    ...(care ? [`- **${care}:** ${payeeNote ?? ""}`] : []),
    `- **Pay:** ${payee}, ${forkPaymentFigure(payment)}`,
    `- **For:** ${payment.for}`,
    `- **With:** ${method}${to ? `, to ${to}` : ""}`,
  ].join("\n");
}

const AMOUNT = /^([+-]?)(\d{1,9}(?:\.\d{1,2})?) ([A-Za-z][A-Za-z ]{0,19})$/;
/** A figure as it is saved, "+200 USD" or "6 hours", or null for words that are none. */
export function readForkAmount(given: string): string | null {
  const text = given.trim().replace(/,(?=\d{3}\b)/g, "");
  const dollars = /^([+-]?)\$(\d.*)$/.exec(text);
  const amount = dollars ? `${dollars[1]}${dollars[2]!.replace(/ ?USD$/, "")} USD` : text;
  return AMOUNT.test(amount) ? amount : null;
}
/** Its parts, for an app to write in its own language. */
export function forkAmountParts(amount: string) {
  const [, sign, value, unit] = AMOUNT.exec(amount) ?? [];
  return value && unit
    ? { sign: sign as "" | "+" | "-", value, unit, isMoney: /^[A-Z]{3}$/.test(unit) }
    : null;
}
