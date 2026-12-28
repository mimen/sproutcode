import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxLine,
  type ForkInboxUpdateEntry,
} from "./forkInboxList.ts";
import {
  type ForkInboxPlaced,
  forkInboxUpdateTalkId,
  type ForkInboxRequestLine,
} from "./forkInboxUpdates.ts";

/** Fork: requests and updates as the one list the user reads down. */

/** The heading over the updates in front of the user. */
export const FORK_GOOD_TO_KNOW = "good-to-know";

export type ForkInboxStreamLine<T> =
  | ForkInboxLine<T>
  | {
      readonly type: "update";
      /** Of its story, so it keeps its place when the story moves on. */
      readonly id: string;
      readonly update: ForkInboxUpdateEntry;
      /** It sits under the request it belongs to. */
      readonly beside?: true | undefined;
      readonly closed?: true | undefined;
    };

const updateLine = (update: ForkInboxUpdateEntry, beside?: true): ForkInboxStreamLine<never> => ({
  type: "update",
  id: forkInboxUpdateTalkId(update),
  update,
  ...(beside ? { beside } : {}),
});

/**
 * Puts updates between the lines of the requests: each one beside its request, and what is good to
 * know after what is due today. In any other arrangement nothing is due first, so it leads.
 */
export function forkInboxStream<T extends ForkInboxEntry>(
  requests: readonly ForkInboxLine<T>[],
  placed: Pick<ForkInboxPlaced<T>, "today" | "goodToKnow" | "later">,
  options: { readonly byDue: boolean },
): readonly ForkInboxStreamLine<T>[] {
  const beside = new Map(
    [...placed.today, ...placed.later].map(({ entry, updates }: ForkInboxRequestLine<T>) => [
      forkInboxEntryId(entry),
      updates,
    ]),
  );
  const good: readonly ForkInboxStreamLine<T>[] = placed.goodToKnow.length
    ? [
        {
          type: "group",
          id: `group:${FORK_GOOD_TO_KNOW}`,
          key: FORK_GOOD_TO_KNOW,
          count: placed.goodToKnow.length,
        },
        ...placed.goodToKnow.map((update) => updateLine(update)),
      ]
    : [];
  const after = options.byDue
    ? requests.findIndex((line) => line.type === "group" && line.key !== "today")
    : 0;
  const at = after < 0 ? requests.length : after;
  const withUpdates = (lines: readonly ForkInboxLine<T>[]) =>
    lines.flatMap((line): readonly ForkInboxStreamLine<T>[] =>
      line.type === "entry"
        ? [line, ...(beside.get(line.id) ?? []).map((update) => updateLine(update, true))]
        : [line],
    );
  return [...withUpdates(requests.slice(0, at)), ...good, ...withUpdates(requests.slice(at))];
}

/** `holdForkInboxLines` for the stream: while the pointer rests on it, nothing moves under a click. */
export function holdForkInboxStream<T extends ForkInboxEntry>(
  shown: readonly ForkInboxStreamLine<T>[],
  entries: readonly T[],
  updates: readonly ForkInboxUpdateEntry[],
): readonly ForkInboxStreamLine<T>[] {
  const requests = new Map(entries.map((entry) => [forkInboxEntryId(entry), entry]));
  const news = new Map(updates.map((update) => [forkInboxUpdateTalkId(update), update]));
  return shown.map((line) => {
    if (line.type === "entry") {
      const entry = requests.get(line.id);
      if (entry) return { type: "entry", id: line.id, entry };
    } else if (line.type === "update") {
      const update = news.get(line.id);
      if (update) return updateLine(update, line.beside);
    } else return line;
    return line.closed ? line : { ...line, closed: true };
  });
}
