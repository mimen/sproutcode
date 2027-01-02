import { expect, it } from "@effect/vitest";
import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ForkInvite } from "@t3tools/contracts/forkInvite";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import { inviteOptions, inviteOrder, pressedOnInvite, readInvite } from "./ForkInboxInvite.ts";

const at = (time: string) => Date.parse(time);
const read = (
  event: { start: string; end: string },
  { now = "2040-01-02T09:00:00-08:00", others = [] as { start: string; end: string }[] } = {},
) =>
  readInvite(
    {
      timeZone: "America/Los_Angeles",
      readAt: "2040-01-02T17:00:00Z",
      from: "2040-01-01",
      to: "2040-01-31",
      events: [
        { id: "walk", title: "Walk", ...event },
        ...others.map((other, index) => ({ title: `Other ${index}`, ...other })),
      ],
    },
    { id: "walk", from: "Priya Nair" },
    at(now),
  );
const press = (invite: ForkInvite, pick: string, now: string) =>
  pressedOnInvite(
    {
      type: "user_input_request",
      requestId: RuntimeRequestId.make("fork:inbox:a:0"),
      questions: [{ id: "a", options: inviteOptions(invite, []), forkInvite: invite }],
    } as unknown as OrchestrationV2TurnItem,
    pick,
    at(now),
  );

it.effect("covers the days of the event, whole days and midnight included", () =>
  Effect.gen(function* () {
    const days = (invite: ForkInvite) => [invite.from, invite.to];
    const fair = yield* read(
      { start: "2040-01-05", end: "2040-01-07" },
      {
        others: [
          { start: "2040-01-04", end: "2040-01-05" },
          { start: "2040-01-06T09:00", end: "2040-01-06T10:00" },
          { start: "2040-01-07T09:00", end: "2040-01-07T10:00" },
        ],
      },
    );
    expect(days(fair)).toEqual(["2040-01-05", "2040-01-06"]);
    expect(fair.others.map(({ title }) => title)).toEqual(["Other 1"]);
    expect(inviteOrder(fair, "Accept", { open: true })).toContain(
      "all day, 2040-01-05 to before 2040-01-07",
    );
    expect(days(yield* read({ start: "2040-01-05T22:00", end: "2040-01-06T00:00" }))).toEqual([
      "2040-01-05",
      "2040-01-05",
    ]);
    expect(days(yield* read({ start: "2040-01-05T22:00", end: "2040-01-06T01:00" }))).toEqual([
      "2040-01-05",
      "2040-01-06",
    ]);
  }),
);

it.effect("takes no yes to one that is over, and still takes a no", () =>
  Effect.gen(function* () {
    const walk = { start: "2040-01-05T14:00", end: "2040-01-05T15:00" };
    const invite = yield* read(walk);
    // While it runs, someone can still say they are coming.
    expect(yield* press(invite, "Accept", "2040-01-05T14:30:00-08:00")).toBe(invite);
    const after = "2040-01-05T15:00:00-08:00";
    expect(yield* press(invite, "Accept", after).pipe(Effect.flip)).toMatch(/already over/);
    expect(yield* press(invite, "Decline", after)).toBe(invite);
    expect(yield* read(walk, { now: after }).pipe(Effect.flip)).toMatch(/already over/);
    // A whole day is over once it is.
    const day = yield* read({ start: "2040-01-05", end: "2040-01-06" });
    expect(yield* press(day, "Accept", "2040-01-05T23:59:00-08:00")).toBe(day);
    expect(yield* press(day, "Accept", "2040-01-06T00:00:00-08:00").pipe(Effect.flip)).toMatch(
      /already over/,
    );
  }),
);
