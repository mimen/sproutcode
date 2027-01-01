import { forkInboxDecisions } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

/** Fork: where a thread's requests are in its chat. Each app has its own rows, the rules are one. */

type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

interface ChatRow {
  readonly id: string;
  readonly createdAt: string;
}

/** What the rules need to know of an app's rows, and the changes they make to one. */
export interface ForkChatRows<Row extends ChatRow> {
  /** The item a row shows, if it shows one alone. */
  readonly itemOf: (row: Row) => OrchestrationV2TurnItem | undefined;
  readonly runOf: (row: Row) => string | null | undefined;
  /** The same row at another time and in another turn. Null is in none. */
  readonly moved: (row: Row, createdAt: string, runId: string | null) => Row;
  /** The place where a request that is over was asked. It is drawn as nothing. */
  readonly marker: (row: Row, createdAt: string) => Row;
}

/** One that only this device draws: what a bot reported, or a request of another thread. */
export interface ForkReportedRow<Row extends ChatRow> {
  readonly requestId: string;
  readonly row: Row;
}

interface Placed<Row> {
  /** Where its agent asked what it asks now. */
  readonly asked: Row;
  /** That is later than where the request first was. */
  readonly isLater: boolean;
  /** Where it was over. Null while it is open. */
  readonly line: Row | null;
}

/** An answer held for a connection is over when it arrived, not when it was pressed. */
const SAME_MOMENT_MS = 60_000;

/** When the user or the agent was done with it. Null while it is open. */
function overAt(item: QuestionItem, pressedAt: string | undefined): string | null {
  const closedAt =
    item.status !== "waiting" && item.completedAt ? DateTime.formatIso(item.completedAt) : null;
  if (!closedAt || !pressedAt) return closedAt ?? pressedAt ?? null;
  // The server has it a moment after the press, and the line must not move for that.
  const wait = Date.parse(closedAt) - Date.parse(pressedAt);
  return wait >= 0 && wait < SAME_MOMENT_MS ? pressedAt : closedAt;
}

const byTime = (a: ChatRow, b: ChatRow) => a.createdAt.localeCompare(b.createdAt);

/**
 * Puts the chat in the order things happened: a question that is over is a line at the moment it was
 * over, and an open one is where its agent last asked it. The same array when nothing moves, and the
 * same one again for the same input, since every row is made anew for another.
 *
 * `pressed` has a line for each request the user dealt with on this device: its id, a tab, and when.
 */
export function createForkRequestPlaces<Row extends ChatRow>(rows: ForkChatRows<Row>) {
  const placedByRow = new WeakMap<
    Row,
    { readonly pressedAt: string | undefined; readonly placed: Placed<Row> | null }
  >();
  const movedByRow = new WeakMap<Row, { readonly key: string; readonly row: Row }>();
  const chats = new WeakMap<
    readonly Row[],
    {
      readonly reported: readonly ForkReportedRow<Row>[];
      readonly pressed: string;
      readonly chat: readonly Row[];
    }
  >();

  function place(row: Row, item: QuestionItem, pressedAt: string | undefined): Placed<Row> | null {
    const endedAt = overAt(item, pressedAt);
    const decisions = forkInboxDecisions(item);
    const lastAt = decisions.length > 1 ? decisions.at(-1)!.at : undefined;
    const isLater = lastAt !== undefined && lastAt > row.createdAt;
    if (!endedAt && !isLater) return null;
    const askedAt = isLater ? lastAt : row.createdAt;
    if (!endedAt)
      return { asked: rows.moved(row, askedAt, rows.runOf(row) ?? null), isLater, line: null };
    return {
      asked: rows.marker(row, askedAt),
      isLater,
      // A turn would count the time until the user answered as its own, and could fold it away.
      line: rows.moved(row, endedAt > askedAt ? endedAt : askedAt, null),
    };
  }

  function placeOf(row: Row, pressed: ReadonlyMap<string, string>): Placed<Row> | null {
    const item = rows.itemOf(row);
    if (item?.type !== "user_input_request" || !item.questions[0]?.forkRevision) return null;
    const pressedAt = pressed.get(item.requestId);
    const known = placedByRow.get(row);
    if (known && known.pressedAt === pressedAt) return known.placed;
    const placed = place(row, item, pressedAt);
    placedByRow.set(row, { pressedAt, placed });
    return placed;
  }

  /** The same row again for the same place, so that it is drawn once. */
  function movedOnce(row: Row, createdAt: string, runId: string | null): Row {
    const key = `${createdAt}\n${runId}`;
    const known = movedByRow.get(row);
    if (known?.key === key) return known.row;
    const moved = rows.moved(row, createdAt, runId);
    movedByRow.set(row, { key, row: moved });
    return moved;
  }

  function placeAll(
    entries: readonly Row[],
    reported: readonly ForkReportedRow<Row>[],
    pressed: string,
  ): readonly Row[] {
    const pressedAt = new Map(
      pressed ? pressed.split("\n").map((line) => line.split("\t") as [string, string]) : [],
    );
    const later: Row[] = [];
    const over: Row[] = [];
    let next: Row[] | null = null;
    for (const [index, row] of entries.entries()) {
      const placed = placeOf(row, pressedAt);
      if (placed) {
        next ??= entries.slice(0, index);
        if (placed.isLater) later.push(placed.asked);
        else next.push(placed.asked);
        if (placed.line) over.push(placed.line);
      } else next?.push(row);
    }
    for (const { requestId, row } of reported)
      if (!entries.some(({ id }) => id === row.id)) {
        const item = rows.itemOf(row);
        const pressedHere = pressedAt.get(requestId);
        // Another thread's request is over when that thread has the answer.
        const at = item?.type === "user_input_request" ? overAt(item, pressedHere) : pressedHere;
        if (at) over.push(movedOnce(row, at, null));
        else later.push(row);
      }
    if (later.length + over.length === 0) return next ?? entries;
    next ??= [...entries];
    for (const row of later.sort(byTime)) {
      const after = next.findLastIndex(({ createdAt }) => createdAt <= row.createdAt);
      const before = next[after];
      // A turn is one stretch of rows with the same run, so what moves into one takes its run.
      const runId = (before && rows.runOf(before)) ?? null;
      next.splice(after + 1, 0, movedOnce(row, row.createdAt, runId));
    }
    // From the end, in one pass, since a long chat can have many of them.
    over.sort(byTime);
    const chat: Row[] = [];
    for (const row of [...next].reverse()) {
      while (over.length > 0 && over.at(-1)!.createdAt >= row.createdAt) chat.push(over.pop()!);
      chat.push(row);
    }
    return [...over, ...chat.reverse()];
  }

  return (
    entries: readonly Row[],
    reported: readonly ForkReportedRow<Row>[] = [],
    pressed = "",
  ): readonly Row[] => {
    const known = chats.get(entries);
    if (
      known?.pressed === pressed &&
      known.reported.length === reported.length &&
      known.reported.every(({ row }, index) => row === reported[index]!.row)
    )
      return known.chat;
    const chat = placeAll(entries, reported, pressed);
    chats.set(entries, { reported, pressed, chat });
    return chat;
  };
}
