// fork: tasks. Someone the user has to pay. No part of it is enough to take money with.
import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

const line = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));
/** A line with words for the agent. They go on the text as sent: a plain `annotate` never reaches it. */
export const toldLine = (max: number, description: string) =>
  line(max).pipe(Schema.annotateEncoded({ description }));

/** Whether the user paid this person this way before. An app that is behind reads a word it does not know. */
export const ForkPayeeDetails = Schema.Literals(["known", "new", "changed"]);

export const ForkTaskPayment = Schema.Struct({
  payee: line(120),
  /** A decimal string, so nothing rounds it. */
  amount: Schema.String.check(Schema.isPattern(/^(?=.*[1-9])\d{1,9}(?:\.\d{1,2})?$/)),
  currency: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
  for: line(120),
  method: toldLine(60, "Zelle, Venmo, check, ACH, wire or Payment link."),
  to: Schema.optional(line(120)).annotate({
    description:
      "What to copy: phone, email, @handle, address, or Chase ••4821. T3 refuses a full account, routing or card number, in facts too.",
  }),
  payeeDetails: ForkPayeeDetails.annotate({
    description:
      "known: paid this way before. new: never paid. changed: the money goes elsewhere than last time, or to a page not used before. Confirm a change first, through a contact you already had. If you could not, it is changed.",
  }),
  payeeNote: Schema.optional(line(300)).annotate({
    description: "Unless known: what is new, where earlier payments went, how the details arrived.",
  }),
});
export type ForkTaskPayment = typeof ForkTaskPayment.Type;

const digitsOf = (text: string) => text.replace(/\D/g, "");
/** Runs of digits, also when they are written in groups. */
const numbersIn = (text: string) => text.match(/\+?\(?\d(?:[\s().-]{0,2}\d)+/g) ?? [];

/** The check digit every card number has. */
function isCard(digits: string) {
  if (digits.length < 13 || digits.length > 19) return false;
  const sum = [...digits].reverse().reduce((total, digit, index) => {
    const value = Number(digit) * (index % 2 === 1 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}
/** As people write one: with a country code, or in groups. Ten digits in a row could be an account. */
const isPhone = (written: string) =>
  /^\+\d[\d\s().-]{6,18}$/.test(written) ||
  /^(?:1[\s.-])?\(?\d{3}\)?[\s.-]{1,2}\d{3}[\s.-]\d{4}$/.test(written);
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/;

/** Whether a text holds a whole card number, or a bank's own number for an account. */
export const hasFullCard = (text: string) =>
  IBAN.test(text) || numbersIn(text).some((written) => isCard(digitsOf(written)));
/** The same, and any number too long to be the last four digits or a phone. */
export const hasFullAccount = (text: string) =>
  hasFullCard(text) ||
  numbersIn(text).some((written) => digitsOf(written).length > 6 && !isPhone(written.trim()));

/** A long number that the text itself calls an account. */
export const hasNamedAccount = (text: string) =>
  /\b(?:account|acct|routing|iban|card)\b[^\d\n]{0,24}\d(?:[\s-]?\d){6,}/i.test(text);

/** Paid on a page of the payee, so there is nothing to copy. */
export const isPaymentLink = ({ method }: ForkTaskPayment) => /\bpay(?:ment)? link\b/i.test(method);
/** Paid where the full details are, so the user needs the way there. */
export const needsPaymentLink = (payment: ForkTaskPayment) =>
  isPaymentLink(payment) || /\b(?:ach|wire|bank transfer|direct deposit)\b/i.test(payment.method);
