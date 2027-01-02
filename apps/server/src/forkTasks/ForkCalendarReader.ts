// fork: tasks. Reads the user's calendars with the command their bots already use. It only ever
// lists: the scheduler bot is the one that writes. Which calendars comes from the user's own
// profile beside the bots' briefs, so a change there needs no release, and nothing here names one.
import type { ForkTaskScheduleInput } from "@t3tools/contracts/forkTaskPlan";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { parse as parseToml } from "smol-toml";

import { resolveGogCommand } from "../forkCommaDrafts/gogGmailDrafts.ts";
import { expandHomePath } from "../os-jank.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ServerSettings from "../serverSettings.ts";

const ONE_CALL = Duration.seconds(25);
/** Two weeks of one calendar are far smaller. */
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const COLORS_FOR_MS = Duration.toMillis(Duration.days(1));

/** An address, as Google names a calendar. Never a flag, and nothing a command could read twice. */
const CalendarId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][^\s@]*@[^\s@]+$/));
const Profile = Schema.Struct({
  calendars: Schema.Struct({
    freebusy: Schema.Array(CalendarId).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
  }),
});
const decodeProfile = Schema.decodeUnknownEffect(Profile);
const isGroup = (id: string) => id.endsWith(".calendar.google.com");

const At = Schema.Struct({
  dateTime: Schema.optional(Schema.String),
  date: Schema.optional(Schema.String),
});
const GoogleEvent = Schema.Struct({
  id: Schema.String,
  iCalUID: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String),
  eventType: Schema.optional(Schema.String),
  summary: Schema.optional(Schema.String),
  start: At,
  end: At,
  colorId: Schema.optional(Schema.String),
  transparency: Schema.optional(Schema.String),
  attendees: Schema.optional(
    Schema.Array(
      Schema.Struct({
        self: Schema.optional(Schema.Boolean),
        responseStatus: Schema.optional(Schema.String),
      }),
    ),
  ),
});
const decodeEvents = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.NullOr(Schema.Array(GoogleEvent))),
);
const Busy = Schema.Record(
  Schema.String,
  Schema.Struct({
    busy: Schema.optional(
      Schema.NullOr(Schema.Array(Schema.Struct({ start: Schema.String, end: Schema.String }))),
    ),
    errors: Schema.optional(Schema.NullOr(Schema.Array(Schema.Unknown))),
  }),
);
const decodeBusy = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Union([Schema.Struct({ calendars: Busy }), Busy])),
);
const decodeCalendars = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.NullOr(
      Schema.Array(
        Schema.Struct({ id: Schema.String, backgroundColor: Schema.optional(Schema.String) }),
      ),
    ),
  ),
);

/** The colors an event can be given of its own, as Google Calendar draws them. */
const EVENT_COLORS: Readonly<Record<string, string>> = {
  "1": "#7986cb",
  "2": "#33b679",
  "3": "#8e24aa",
  "4": "#e67c73",
  "5": "#f6bf26",
  "6": "#f4511e",
  "7": "#039be5",
  "8": "#616161",
  "9": "#3f51b5",
  "10": "#0b8043",
  "11": "#d50000",
};

/** As the scheduler passes one. */
export type ForkReadEvent = NonNullable<ForkTaskScheduleInput["calendar"]>["events"][number];

/** Says what kind of thing went wrong, and never which calendar or what is on it. */
export class CalendarUnread extends Schema.TaggedError<CalendarUnread>()("CalendarUnread", {
  reason: Schema.Literals(["command", "timeout", "refused", "answer"]),
}) {
  override get message(): string {
    return `The calendar could not be read: ${this.reason}.`;
  }
}

/** The user's calendars, where this machine can read them itself. */
export class ForkCalendarReader extends Context.Service<
  ForkCalendarReader,
  {
    /**
     * Everything from `from` up to, and without, `until`. All of the calendars or a failure, since a
     * week with one missing looks freer than it is. Null where nobody set up what to read.
     */
    readonly read: (input: {
      readonly from: string;
      readonly until: string;
    }) => Effect.Effect<readonly ForkReadEvent[] | null, CalendarUnread>;
  }
>()("t3/forkTasks/ForkCalendarReader") {}

const unread = (reason: CalendarUnread["reason"]) => new CalendarUnread({ reason });

const make = Effect.gen(function* () {
  const processes = yield* ProcessRunner.ProcessRunner;
  const settings = yield* ServerSettings.ServerSettingsService;
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  let colors: { readonly at: number; readonly of: ReadonlyMap<string, string> } | undefined;

  /** The profile lies beside the folder the briefs are in. Read each time, as the briefs are. */
  const calendars = Effect.gen(function* () {
    const { forkBotsDirectory } = yield* settings.getSettings;
    if (forkBotsDirectory === "") return null;
    const briefs = path.resolve(
      yield* expandHomePath(forkBotsDirectory).pipe(Effect.provideService(Path.Path, path)),
    );
    const text = yield* files.readFileString(
      path.join(path.dirname(briefs), "profile", "personal.toml"),
    );
    const profile = yield* Effect.try({
      try: () => parseToml(text),
      catch: () => unread("answer"),
    });
    return (yield* decodeProfile(profile)).calendars.freebusy;
    // The cause would quote the file.
  }).pipe(Effect.orElseSucceed(() => null));

  const run = Effect.fn("ForkCalendarReader.run")(function* (account: string, args: string[]) {
    const output = yield* processes
      .run({
        command: yield* resolveGogCommand(files, path),
        args: ["cal", ...args, "-j", "--results-only", "--no-input", "-a", account],
        timeout: ONE_CALL,
        maxOutputBytes: MAX_OUTPUT_BYTES,
      })
      .pipe(
        Effect.mapError((error) =>
          unread(error._tag === "ProcessTimeoutError" ? "timeout" : "command"),
        ),
      );
    return output.code === 0 ? output.stdout : yield* unread("refused");
  });

  const events = Effect.fn("ForkCalendarReader.events")(function* (
    calendar: string,
    account: string,
    input: { readonly from: string; readonly until: string },
  ) {
    // Without all pages it stops at ten events and does not say so.
    const text = yield* run(account, [
      "events",
      calendar,
      "--from",
      input.from,
      "--to",
      input.until,
      "--all-pages",
    ]);
    return (yield* decodeEvents(text).pipe(Effect.mapError(() => unread("answer")))) ?? [];
  });

  /** For a calendar that shows when it is busy and no more. */
  const busy = Effect.fn("ForkCalendarReader.busy")(function* (
    calendar: string,
    account: string,
    input: { readonly from: string; readonly until: string },
  ) {
    const text = yield* run(account, [
      "freebusy",
      calendar,
      "--from",
      `${input.from}T00:00:00Z`,
      "--to",
      `${input.until}T23:59:59Z`,
    ]);
    const answer = yield* decodeBusy(text).pipe(Effect.mapError(() => unread("answer")));
    const all = "calendars" in answer ? (answer.calendars as typeof Busy.Type) : answer;
    const own = all[calendar];
    if (!own || own.errors?.length) return yield* unread("refused");
    return (own.busy ?? []).map(({ start, end }): typeof GoogleEvent.Type => ({
      id: "",
      start: { dateTime: start },
      end: { dateTime: end },
    }));
  });

  const colorsOf = Effect.fn("ForkCalendarReader.colors")(function* (accounts: readonly string[]) {
    const now = yield* Clock.currentTimeMillis;
    if (colors && now - colors.at < COLORS_FOR_MS) return colors.of;
    const lists = yield* Effect.forEach(
      accounts,
      (account) =>
        run(account, ["calendars"]).pipe(
          Effect.flatMap(decodeCalendars),
          Effect.map((list) => list ?? []),
          Effect.option,
        ),
      { concurrency: "unbounded" },
    );
    const of = new Map<string, string>();
    for (const list of lists.toReversed())
      for (const { id, backgroundColor } of Option.getOrElse(list, () => []))
        if (backgroundColor) of.set(id, backgroundColor);
    // An account that did not answer is asked again with the next reading.
    if (Option.isSome(lists[0]!)) colors = { at: now, of };
    return of;
  });

  const read: ForkCalendarReader["Service"]["read"] = Effect.fn("ForkCalendarReader.read")(
    function* (input) {
      const ids = yield* calendars;
      if (!ids) return null;
      // One named like an account may be one that is signed in. All others are shared with the first.
      const first = ids.find((id) => !isGroup(id));
      if (!first) return null;
      const one = (calendar: string) => {
        const shared = events(calendar, first, input).pipe(
          Effect.catch((error) => busy(calendar, first, input).pipe(Effect.mapError(() => error))),
        );
        if (calendar === first) return events(calendar, first, input);
        if (isGroup(calendar)) return shared;
        return events(calendar, calendar, input).pipe(Effect.catch(() => shared));
      };
      const [lists, tones] = yield* Effect.all(
        [
          Effect.forEach(ids, one, { concurrency: "unbounded" }),
          colorsOf(ids.filter((id) => !isGroup(id)).slice(0, 2)),
        ],
        { concurrency: "unbounded" },
      );
      const seen = new Set<string>();
      return lists.flatMap((list, index) =>
        list.flatMap((event): ForkReadEvent[] => {
          const start = event.start.dateTime ?? event.start.date;
          const end = event.end.dateTime ?? event.end.date;
          const me = event.attendees?.find(({ self }) => self)?.responseStatus;
          if (
            !start ||
            !end ||
            event.status === "cancelled" ||
            event.eventType === "birthday" ||
            me === "declined"
          )
            return [];
          // One meeting can sit on two of them.
          const key = `${event.iCalUID ?? event.id}\n${start}`;
          if (event.id !== "" && seen.has(key)) return [];
          seen.add(key);
          const color = EVENT_COLORS[event.colorId ?? ""] ?? tones.get(ids[index]!);
          return [
            {
              ...(event.id ? { id: event.id } : {}),
              title: event.summary?.trim() || "Busy",
              start,
              end,
              ...(color ? { color } : {}),
              ...(me === "needsAction" ? { answered: false } : {}),
              ...(event.transparency === "transparent" ? { busy: false } : {}),
            },
          ];
        }),
      );
    },
  );
  return ForkCalendarReader.of({ read });
});

export const layer = Layer.effect(ForkCalendarReader, make).pipe(
  Layer.provide(ProcessRunner.layer),
);

/** The day so many after this one. */
export const dayPlus = (day: string, days: number) =>
  DateTime.formatIsoDateUtc(DateTime.add(DateTime.makeUnsafe(day), { days }));
