// fork: tasks. Against a made-up command and made-up calendars, never the real ones.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerSettings from "../serverSettings.ts";
import * as ForkCalendarReader from "./ForkCalendarReader.ts";

const MAIN = "robin@example.com";
const WORK = "robin@work.example";
const SHARED = "orchard@group.calendar.google.com";
const DAYS = { from: "2040-01-02", until: "2040-01-16" };

// Answers with the file named after what it was asked, and fails where there is none.
const GOG = `#!/bin/sh
here="$(dirname "$0")"
echo "$*" >> "$here/asked"
case "$2" in calendars) what=calendars ;; *) what="$2 $3" ;; esac
for last; do :; done
cat "$here/$what as $last" 2>/dev/null || { echo "no access to $3" >&2; exit 4; }
`;

const event = (id: string, more = {}) => ({
  id,
  summary: `Event ${id}`,
  start: { dateTime: "2040-01-03T12:00:00-08:00" },
  end: { dateTime: "2040-01-03T13:00:00-08:00" },
  ...more,
});

const reading = (answers: Record<string, unknown>, profile: string | null) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const home = yield* files.makeTempDirectoryScoped({ prefix: "fork-calendar-" });
    const bin = `${home}/.local/bin`;
    yield* files.makeDirectory(bin, { recursive: true });
    yield* files.makeDirectory(`${home}/config/profile`, { recursive: true });
    yield* files.writeFileString(`${bin}/gog`, GOG);
    yield* files.chmod(`${bin}/gog`, 0o755);
    if (profile !== null)
      yield* files.writeFileString(`${home}/config/profile/personal.toml`, profile);
    for (const [name, answer] of Object.entries(answers))
      yield* files.writeFileString(`${bin}/${name}`, JSON.stringify(answer));
    const result = yield* Effect.gen(function* () {
      const reader = yield* ForkCalendarReader.ForkCalendarReader;
      return yield* reader.read(DAYS);
    }).pipe(
      Effect.provide(
        ForkCalendarReader.layer.pipe(
          Layer.provide(ServerSettings.layerTest({ forkBotsDirectory: `${home}/config/bots` })),
          Layer.provideMerge(ConfigProvider.layer(ConfigProvider.fromUnknown({ HOME: home }))),
        ),
      ),
      Effect.result,
    );
    const asked = yield* files.readFileString(`${bin}/asked`).pipe(Effect.orElseSucceed(() => ""));
    return { result, asked: asked.split("\n").filter(Boolean) };
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

const listing = (...ids: string[]) =>
  `[calendars]\nfreebusy = [${ids.map((id) => `"${id}"`).join(", ")}]\n`;

it.effect("reads every calendar the way its owner can, and only ever lists", () =>
  Effect.gen(function* () {
    const { result, asked } = yield* reading(
      {
        [`events ${MAIN} as ${MAIN}`]: [
          event("lunch", { iCalUID: "one" }),
          event("gone", { status: "cancelled" }),
          event("no", { attendees: [{ self: true, responseStatus: "declined" }] }),
          event("cake", { eventType: "birthday" }),
          event("maybe", { attendees: [{ self: true, responseStatus: "needsAction" }] }),
          event("fyi", { transparency: "transparent", colorId: "11", summary: undefined }),
        ],
        // Not signed in, so the first account reads it, as the same meeting sits on both.
        [`events ${WORK} as ${MAIN}`]: [event("lunch-copy", { iCalUID: "one" })],
        // Shows when it is busy and no more.
        [`freebusy ${SHARED} as ${MAIN}`]: {
          calendars: {
            [SHARED]: { busy: [{ start: "2040-01-04T17:00:00Z", end: "2040-01-04T18:00:00Z" }] },
          },
        },
        [`calendars as ${MAIN}`]: [{ id: MAIN, backgroundColor: "#123456" }],
      },
      listing(MAIN, WORK, SHARED),
    );
    assert.equal(result._tag, "Success");
    const when = { start: "2040-01-03T12:00:00-08:00", end: "2040-01-03T13:00:00-08:00" };
    assert.deepEqual(result._tag === "Success" && result.success, [
      { id: "lunch", title: "Event lunch", ...when, color: "#123456" },
      { id: "maybe", title: "Event maybe", ...when, color: "#123456", answered: false },
      { id: "fyi", title: "Busy", ...when, color: "#d50000", busy: false },
      { title: "Busy", start: "2040-01-04T17:00:00Z", end: "2040-01-04T18:00:00Z" },
    ]);
    for (const line of asked)
      assert.match(line, /^cal (events|freebusy|calendars) .*--no-input -a \S+$/);
  }),
);

it.effect("one calendar that can't be read fails them all, and the failure names nobody", () =>
  Effect.gen(function* () {
    const { result } = yield* reading(
      { [`events ${MAIN} as ${MAIN}`]: [event("lunch")] },
      listing(MAIN, SHARED),
    );
    assert.equal(result._tag, "Failure");
    if (result._tag !== "Failure") return;
    assert.include(String(result.failure), "could not be read: refused");
    assert.notMatch(String(result.failure), /robin|orchard/);
  }),
);

it.effect("asks for nothing without a list of calendars it can trust", () =>
  Effect.gen(function* () {
    for (const profile of [
      null,
      "not toml [",
      "[calendars]\nfreebusy = []\n",
      listing(MAIN, "--account=x@example.com"),
      listing(MAIN, "two words@example.com"),
    ]) {
      const { result, asked } = yield* reading({}, profile);
      assert.deepEqual(result._tag === "Success" && result.success, null);
      assert.deepEqual(asked, []);
    }
  }),
);
