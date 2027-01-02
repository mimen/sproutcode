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

/** The calendar's times still open to offer, as the list's own query reads them. */
export interface OfferedTimes {
  readonly timeZone: string;
  readonly minutes: number;
  readonly starts: readonly string[];
}

function eventFacts({ timeZone, minutes, starts }: OfferedTimes): ForkInboxRowFacts["event"] {
  const [start] = starts;
  if (start === undefined) return undefined;
  return starts.length === 1 ? { start, minutes, timeZone } : { offers: starts.length };
}

export function inboxRowFacts(input: {
  readonly category: string;
  readonly facts: ForkInboxFacts | undefined;
  readonly offered?: OfferedTimes | undefined;
  readonly signIn?: string | undefined;
}): ForkInboxRowFacts {
  const { category, facts = {}, offered, signIn } = input;
  const { payment, amount, pullRequest } = facts;
  const media = facts.media && mediaFacts(facts.media);
  const event = offered && eventFacts(offered);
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
