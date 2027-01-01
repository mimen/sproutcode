import type { ForkTaskBlock } from "@t3tools/contracts/forkTaskPlan";
import type { ForkTask } from "@t3tools/contracts/forkTasks";
import { forkWallMinutes } from "@t3tools/contracts/forkCalendar";
import * as DateTime from "effect/DateTime";

import { isoOf, offerLabel } from "../orchestration-v2/ForkInboxCalendar.ts";

const about = ({ id, version }: ForkTaskBlock) => `${id} · version ${version}`;

function when(block: ForkTaskBlock) {
  const zone = DateTime.zoneMakeNamedUnsafe(block.timeZone);
  return `${offerLabel(block)} (${block.timeZone}), ${isoOf(block.start, zone)} to ${isoOf(block.end, zone)}`;
}

function line(task: ForkTask, index: number) {
  const { place } = task;
  const where = place && [place.name, place.address].filter(Boolean).join(", ");
  return `${index + 1}. ${[task.title, `${task.minutes} min`, where, task.id].filter(Boolean).join(" · ")}`;
}

/** What the scheduler reads once the user picked a time. */
export function forkTaskBookMessage(
  block: ForkTaskBlock,
  tasks: readonly ForkTask[],
  /** The user put it over something they already had. */
  over: boolean,
): string {
  const spare =
    forkWallMinutes(block.end) -
    forkWallMinutes(block.start) -
    (block.travel ?? 0) -
    tasks.reduce((sum, { minutes }) => sum + minutes, 0);
  return [
    `[${block.eventId ? "Move" : "Book"} the time the user picked · ${about(block)}]`,
    when(block),
    `Tasks, in order:\n${tasks.map(line).join("\n")}`,
    ...(spare > 0
      ? [`The user blocks off ${spare} minutes more than these need. Keep all of it.`]
      : []),
    ...(over ? ["It lies over something on the calendar. The user saw that and chose it."] : []),
    block.eventId
      ? `Read the calendar once more, then move event ${block.eventId} there.`
      : "Read the calendar once more, then add one event there, on the user's own calendar, with no guests.",
    `Say how it went with t3_user_task_schedule: booked with the event's id${over ? "" : ", or failed if something new is in the way. Then change nothing on the calendar, and suggest another time"}.`,
  ].join("\n\n");
}

/** What the scheduler reads once a time it knew of is over. */
export const forkTaskClearMessage = (block: ForkTaskBlock) =>
  [
    `[Free a time · ${about(block)}]`,
    when(block),
    "The user no longer needs this time.",
    block.eventId
      ? `Delete event ${block.eventId} from their calendar. Nothing to report back.`
      : "If you already added its event, delete that event. Nothing to report back.",
  ].join("\n\n");

export const FORK_TASK_REFRESH_MESSAGE = [
  "[Read the calendar · asked by the user]",
  "They are choosing a time for their tasks. Read their calendars for the next two weeks and save them with t3_user_task_schedule. Update your suggestions in the same call if they no longer fit.",
].join("\n\n");
