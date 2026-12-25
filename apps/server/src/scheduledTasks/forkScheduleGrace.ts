import type { ScheduledTaskSchedule } from "@t3tools/contracts/scheduledTask";
import * as DateTime from "effect/DateTime";

const HOUR_MS = 60 * 60_000;

/**
 * Scales `fixed_time` catch-up grace by minimum gap between runs (12h daily, 24h every 2d,
 * 36h every 3-6d, 72h weekly), always below the shortest DST-adjusted gap between occurrences.
 */
function forkFixedTimeGraceMs(schedule: ScheduledTaskSchedule): number {
  if (schedule.type !== "fixed_time") return 0;
  const unique = [...new Set(schedule.weekdays ?? [])].toSorted((a, b) => a - b);
  if (unique.length === 0 || unique.length >= 7) return 12 * HOUR_MS;
  if (unique.length === 1) return 72 * HOUR_MS;
  let minGapDays = 7;
  for (let i = 0; i < unique.length; i += 1) {
    const current = unique[i]!;
    const next = unique[(i + 1) % unique.length]!;
    const gap = (next - current + 7) % 7;
    if (gap > 0 && gap < minGapDays) minGapDays = gap;
  }
  if (minGapDays <= 1) return 12 * HOUR_MS;
  if (minGapDays === 2) return 24 * HOUR_MS;
  return 36 * HOUR_MS;
}

export function forkIsMissedFixedTimeRun(
  schedule: ScheduledTaskSchedule,
  dueAt: DateTime.DateTime,
  now: DateTime.DateTime,
): boolean {
  if (schedule.type !== "fixed_time") return false;
  return (
    DateTime.toEpochMillis(now) - DateTime.toEpochMillis(dueAt) > forkFixedTimeGraceMs(schedule)
  );
}

/**
 * Returns the latest fixed-time slot at or before `now` that is still inside the schedule's
 * cadence-aware grace window, or null when the most recent slot is already past grace.
 */
export function forkCurrentFixedTimeSlot(
  schedule: ScheduledTaskSchedule,
  now: DateTime.DateTime,
  nextRun: (schedule: ScheduledTaskSchedule, from: DateTime.DateTime) => DateTime.DateTime | null,
): DateTime.DateTime | null {
  if (schedule.type !== "fixed_time") return null;
  const nowMs = DateTime.toEpochMillis(now);
  const graceMs = forkFixedTimeGraceMs(schedule);
  let cursor = DateTime.subtract(now, { milliseconds: graceMs + 1 });
  let latest: DateTime.DateTime | null = null;
  for (let steps = 0; steps < 8; steps += 1) {
    const candidate = nextRun(schedule, cursor);
    if (candidate === null || DateTime.toEpochMillis(candidate) > nowMs) break;
    latest = candidate;
    cursor = candidate;
  }
  return latest;
}
