import { forkWallDay, forkWallMinutes } from "@t3tools/contracts/forkCalendar";
import type { ForkInboxFacts } from "@t3tools/contracts/forkInboxFacts";
import {
  FORK_ROW_PREVIEW_BYTES,
  type ForkInboxRowFacts,
} from "@t3tools/contracts/forkInboxRowFacts";
import { type ForkMediaPiece, forkMediaKind } from "@t3tools/contracts/forkMedia";

/** Fork: what the list carries of a question beside its title. Anything private is left behind here. */

function mediaFacts(media: readonly ForkMediaPiece[]): ForkInboxRowFacts["media"] {
  const pieces = media.flatMap((piece) => {
    const kind = forkMediaKind(piece);
    return kind ? [{ kind, piece }] : [];
  });
  const [first] = pieces;
  if (!first) return undefined;
  const { kind, piece } = first;
  const isSmall = piece.bytes !== undefined && piece.bytes <= FORK_ROW_PREVIEW_BYTES;
  return {
    ...(pieces.every((other) => other.kind === kind) ? { kind } : {}),
    count: pieces.length,
    ...(pieces.length === 1 && piece.seconds !== undefined ? { seconds: piece.seconds } : {}),
    ...(kind === "picture" && isSmall
      ? {
          preview: {
            attachmentId: piece.attachmentId!,
            mimeType: piece.mimeType!,
            ...(piece.name ? { name: piece.name } : {}),
          },
        }
      : {}),
  };
}

/** The times a question is about, as the list's own query reads them: an invite's, or the open offers. */
interface AskedTimes {
  readonly timeZone: string;
  readonly minutes?: number | undefined;
  readonly starts: readonly string[];
  readonly end?: string | undefined;
}

/** How long it is, within one day. An all-day event has no minutes. */
const minutesTo = (start: string, end: string) =>
  start.length > 10 && forkWallDay(start) === forkWallDay(end)
    ? forkWallMinutes(end) - forkWallMinutes(start)
    : 0;

function eventFacts(times: AskedTimes): ForkInboxRowFacts["event"] {
  const { timeZone, starts, end } = times;
  const [start] = starts;
  if (start === undefined) return undefined;
  if (starts.length > 1) return { offers: starts.length };
  const minutes = times.minutes ?? (end === undefined ? 0 : minutesTo(start, end));
  return { start, timeZone, ...(minutes > 0 ? { minutes } : {}) };
}

export function inboxRowFacts(input: {
  readonly category: string;
  readonly facts: ForkInboxFacts | undefined;
  readonly times?: AskedTimes | undefined;
  readonly signIn?: string | undefined;
}): ForkInboxRowFacts {
  const { category, facts = {}, times, signIn } = input;
  const { payment, amount, pullRequest } = facts;
  const media = facts.media && mediaFacts(facts.media);
  const event = times && eventFacts(times);
  return {
    ...(payment
      ? {
          payment: {
            payee: payment.payee,
            amount: payment.amount,
            currency: payment.currency,
            for: payment.for,
            method: payment.method,
            ...(payment.payeeDetails === "known" ? {} : { details: payment.payeeDetails }),
          },
        }
      : {}),
    ...(amount && category === "money" ? { amount } : {}),
    ...(pullRequest
      ? {
          pullRequest: {
            repository: pullRequest.repository,
            number: pullRequest.number,
            ...(pullRequest.host ? { host: pullRequest.host } : {}),
          },
        }
      : {}),
    ...(media ? { media } : {}),
    ...(event ? { event } : {}),
    ...(signIn ? { service: signIn } : {}),
  };
}
