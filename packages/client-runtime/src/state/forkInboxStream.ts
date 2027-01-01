import type { ForkInboxGroupBy } from "./forkInboxFilter.ts";
import {
  forkInboxBotKey,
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

const groupLine = (key: string, count: number): ForkInboxStreamLine<never> => ({
  type: "group",
  id: `group:${key}`,
  key,
  count,
});

/**
 * Each bot's updates under its own heading, after what it asks and before the threads it owns. Bots
 * that only tell something follow those that wait for an answer. A heading counts its updates like
 * its requests, so one with nothing but news never says 0.
 */
function streamByBot<T extends ForkInboxEntry>(
  lines: readonly ForkInboxStreamLine<T>[],
  updates: readonly ForkInboxUpdateEntry[],
): readonly ForkInboxStreamLine<T>[] {
  const news = new Map<string, ForkInboxUpdateEntry[]>();
  for (const update of updates) {
    const key = forkInboxBotKey(update);
    news.set(key, [...(news.get(key) ?? []), update]);
  }
  const stream: ForkInboxStreamLine<T>[] = [];
  let own: readonly ForkInboxUpdateEntry[] = [];
  const end = () => {
    stream.push(...own.map((update) => updateLine(update)));
    own = [];
  };
  for (const line of lines) {
    if (line.type !== "group") {
      stream.push(line);
      continue;
    }
    end();
    if (!line.depth) {
      own = news.get(line.key) ?? [];
      news.delete(line.key);
    }
    stream.push(own.length ? { ...line, count: line.count + own.length } : line);
  }
  end();
  for (const [key, rest] of news)
    stream.push(groupLine(key, rest.length), ...rest.map((update) => updateLine(update)));
  return stream;
}

/**
 * Puts updates between the lines of the requests: each one beside its request, and what is good to
 * know after what is due today. Grouped by bot it sits under its bot. In any other arrangement
 * nothing is due first, so it leads, and without groups it has no heading either.
 */
export function forkInboxStream<T extends ForkInboxEntry>(
  requests: readonly ForkInboxLine<T>[],
  placed: Pick<ForkInboxPlaced<T>, "today" | "goodToKnow" | "later">,
  options: { readonly group: ForkInboxGroupBy },
): readonly ForkInboxStreamLine<T>[] {
  const beside = new Map(
    [...placed.today, ...placed.later].map(({ entry, updates }: ForkInboxRequestLine<T>) => [
      forkInboxEntryId(entry),
      updates,
    ]),
  );
  const withUpdates = (lines: readonly ForkInboxLine<T>[]) =>
    lines.flatMap((line): readonly ForkInboxStreamLine<T>[] =>
      line.type === "entry"
        ? [line, ...(beside.get(line.id) ?? []).map((update) => updateLine(update, true))]
        : [line],
    );
  if (options.group === "bot") return streamByBot(withUpdates(requests), placed.goodToKnow);
  const good: readonly ForkInboxStreamLine<T>[] = placed.goodToKnow.length
    ? [
        ...(options.group === "none"
          ? []
          : [groupLine(FORK_GOOD_TO_KNOW, placed.goodToKnow.length)]),
        ...placed.goodToKnow.map((update) => updateLine(update)),
      ]
    : [];
  const after =
    options.group === "priority"
      ? requests.findIndex((line) => line.type === "group" && line.key !== "today")
      : 0;
  const at = after < 0 ? requests.length : after;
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
