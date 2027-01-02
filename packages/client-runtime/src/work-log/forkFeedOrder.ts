import type { RunId } from "@t3tools/contracts/baseSchemas";

import { createForkRequestPlaces } from "../state/forkRequestPlaces.ts";
import type { ThreadFeedActivity, ThreadFeedEntry } from "./threadFeed.ts";

/** Fork: the phone's feed, for the rules every app places its requests by. */

type Group = Extract<ThreadFeedEntry, { type: "activity-group" }>;

const only = (entry: ThreadFeedEntry): ThreadFeedActivity | undefined =>
  entry.type === "activity-group" && entry.activities.length === 1
    ? entry.activities[0]
    : undefined;

/** Only a row with one activity is ever moved. Its activity says the same as the row does. */
const change = (
  entry: ThreadFeedEntry,
  place: { readonly id?: string; readonly createdAt: string; readonly runId?: RunId | null },
  activity: Partial<ThreadFeedActivity>,
): Group => {
  const group = entry as Group;
  return { ...group, ...place, activities: [{ ...group.activities[0]!, ...place, ...activity }] };
};

const placeFeed = createForkRequestPlaces<ThreadFeedEntry>({
  itemOf: (entry) => only(entry)?.projectedItem.item,
  runOf: (entry) =>
    entry.type === "message" ? entry.message.runId : "runId" in entry ? entry.runId : undefined,
  moved: (entry, createdAt, runId) =>
    change(entry, { createdAt, runId: runId as RunId | null }, { attemptId: null }),
  marker: (entry, createdAt) =>
    change(entry, { id: `${entry.id}:asked`, createdAt }, { forkAsked: true }),
});

/**
 * The feed in the order things happened: a question that is over is a line at the moment it was
 * over. `pressed` has a line for each one the user dealt with on this device, as on web.
 */
export const placeForkFeed = (feed: readonly ThreadFeedEntry[], pressed = "") =>
  placeFeed(feed, undefined, pressed);

/**
 * The rows to draw, without those of the requests the composer shows whole, one id on each line, and
 * without the places where the ones that are over were asked. They go from the finished rows, because
 * the message before a request is kept from folding by the request itself.
 */
export function hideForkRequests<Row extends { readonly type: string }>(
  rows: ReadonlyArray<Row>,
  onComposer: string,
): ReadonlyArray<Row> {
  const ids = new Set(onComposer.split("\n"));
  const shown = rows.filter((row) => {
    const activity = only(row as unknown as ThreadFeedEntry);
    const item = activity?.projectedItem.item;
    return !(
      activity?.forkAsked ||
      (item?.type === "user_input_request" && ids.has(item.requestId)) ||
      (item?.type === "comma_draft" && ids.has(item.id))
    );
  });
  return shown.length === rows.length ? rows : shown;
}
