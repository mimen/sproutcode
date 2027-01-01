import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { IsoDateTime, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { canonicalJsonDigest } from "./canonicalDigest.ts";
import type { ForkBotReport } from "./forkBots.ts";
import { ForkInboxTalk } from "./forkInboxTalk.ts";

/**
 * Fork: news a bot tells the user, with nothing to decide. The report carries a light row for each,
 * since every change to it rewrites the thread record. The body and what goes with it are saved
 * apart, by the row's id, and load when an update is opened.
 */

/** Unread updates one bot keeps, and how many read ones it remembers whole and by id. */
const MAX_UPDATES = 20;
const MAX_PAST = 10;
const MAX_SEEN = 100;
const MAX_RATED = 50;
const MAX_EARLIER = 5;
/** All one bot's updates may add to its thread record, which every change to a report rewrites. */
export const FORK_UPDATE_BYTES = 64 * 1024;
const STORY_BYTES = 32 * 1024;
/** Questions and answers on one bot's updates. */
export const FORK_UPDATE_TALK_BYTES = 32 * 1024;
const MAX_TALK_TEXT = 8_000;

const text = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));

/**
 * The thing an update is about, as a bot passes it. Every agent loads this schema, so a field gets a
 * description only where a bot goes wrong without one. A refusal says the rest.
 */
const ForkUpdateDetailInput = Schema.Union([
  Schema.Struct({ type: Schema.Literal("file"), path: text(4096), alt: text(300) }),
  Schema.Struct({ type: Schema.Literal("page"), attachmentId: text(256) }),
  Schema.Struct({
    type: Schema.Literal("payment"),
    service: Schema.optional(text(60)),
    amount: text(40),
    status: Schema.optional(text(60)),
    /** `Refunds: -$1,260`, one string each: a pair of fields costs every agent more to load. */
    lines: Schema.optional(Schema.Array(text(240)).check(Schema.isMaxLength(12))),
  }),
]);
export type ForkUpdateDetailInput = typeof ForkUpdateDetailInput.Type;

export const ForkBotUpdateInput = Schema.Struct({
  text: text(160),
  url: Schema.optional(text(2000).check(Schema.isPattern(/^https?:\/\/\S+$/i))),
  body: Schema.optional(text(1200)).annotate({
    description: "Only if your own instructions ask for one, or to answer the user about it",
  }),
  kinds: Schema.optional(Schema.Array(text(40)).check(Schema.isMaxLength(3))).annotate({
    description: 'Kinds of news the user could want less of, main one first, such as "Refunds"',
  }),
  /** The bot's own id for the subject. The same id continues the story. */
  story: Schema.optional(text(64)),
  /** The open `decide` id or requestId it belongs beside. */
  request: Schema.optional(text(256)),
  detail: Schema.optional(ForkUpdateDetailInput),
});
export type ForkBotUpdateInput = typeof ForkBotUpdateInput.Type;
export const ForkBotUpdateInputs = Schema.Array(ForkBotUpdateInput).check(Schema.isMaxLength(3));

/** A checked update as the report takes it, once its content is saved. */
export const ForkBotUpdateSent = Schema.Struct({
  text: text(160),
  url: ForkBotUpdateInput.fields.url,
  kinds: ForkBotUpdateInput.fields.kinds,
  story: ForkBotUpdateInput.fields.story,
  request: ForkBotUpdateInput.fields.request,
  id: Schema.optional(TrimmedNonEmptyString),
  detail: Schema.optional(TrimmedNonEmptyString),
  content: Schema.optional(Schema.Literal(true)),
});
export type ForkBotUpdateSent = typeof ForkBotUpdateSent.Type;

/** The thing itself, as stored. `type` is open, so a client can skip one it cannot show. */
export const ForkUpdateDetail = Schema.Struct({
  type: TrimmedNonEmptyString,
  attachmentId: Schema.optional(TrimmedNonEmptyString),
  name: Schema.optional(Schema.String),
  mimeType: Schema.optional(Schema.String),
  alt: Schema.optional(Schema.String),
  height: Schema.optional(Schema.Number),
  heights: Schema.optional(Schema.Array(Schema.Tuple([Schema.Int, Schema.Number]))),
  service: Schema.optional(Schema.String),
  amount: Schema.optional(Schema.String),
  status: Schema.optional(Schema.String),
  lines: Schema.optional(
    Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
  ),
});
export type ForkUpdateDetail = typeof ForkUpdateDetail.Type;

/** What is saved apart from the report, for one entry. */
export const ForkUpdateContent = Schema.Struct({
  body: Schema.optional(Schema.String),
  detail: Schema.optional(ForkUpdateDetail),
});
export type ForkUpdateContent = typeof ForkUpdateContent.Type;

const EntryFields = { id: TrimmedNonEmptyString, text: Schema.String, at: IsoDateTime };

/** What every client reads of an update. Older apps know only the first five. */
const RowFields = {
  /** The newest entry of its story, so clearing it never clears one the user has not seen. */
  ...EntryFields,
  url: Schema.optional(Schema.String),
  /** What its bot called it, main one first. */
  kinds: Schema.optional(Schema.Array(Schema.String)),
  story: Schema.optional(TrimmedNonEmptyString),
  request: Schema.optional(TrimmedNonEmptyString),
  /** The type of its detail. */
  detail: Schema.optional(TrimmedNonEmptyString),
  /** The user gave it lower priority. It stays unread. */
  lowered: Schema.optional(Schema.Literal(true)),
};

export const ForkBotUpdate = Schema.Struct({
  ...RowFields,
  /** It has content saved apart. */
  content: Schema.optional(Schema.Literal(true)),
  /** What the story said before, newest first. */
  earlier: Schema.optional(Schema.Array(Schema.Struct(EntryFields))),
  talk: Schema.optional(ForkInboxTalk),
});
export type ForkBotUpdate = typeof ForkBotUpdate.Type;

export const ForkUpdateRowFields = {
  ...RowFields,
  /** Where its question stands. The words load with the update. */
  talk: Schema.optional(
    Schema.Struct({
      id: TrimmedNonEmptyString,
      waitingSince: Schema.optional(IsoDateTime),
      news: Schema.optional(TrimmedNonEmptyString),
    }),
  ),
};

/** Everything an opened update shows. Its content can be missing, and the headline still stands. */
export const ForkOpenedUpdate = Schema.Struct({
  ...RowFields,
  ...ForkUpdateContent.fields,
  detail: Schema.optional(ForkUpdateDetail),
  earlier: Schema.optional(
    Schema.Array(Schema.Struct({ ...EntryFields, body: Schema.optional(Schema.String) })),
  ),
  talk: Schema.optional(ForkInboxTalk),
});
export type ForkOpenedUpdate = typeof ForkOpenedUpdate.Type;

export const ForkUpdateRating = Schema.Literals(["more", "less"]);
export type ForkUpdateRating = typeof ForkUpdateRating.Type;

/** An update the user rated, with all it takes to put it back unread. */
export const ForkRatedUpdate = Schema.Struct({
  ...EntryFields,
  url: RowFields.url,
  kinds: RowFields.kinds,
  botId: TrimmedNonEmptyString,
  rating: ForkUpdateRating,
  reason: Schema.optional(Schema.String),
  /** `bot`: everything its bot sends, not only this kind. */
  scope: Schema.optional(Schema.String),
  ratedAt: IsoDateTime,
});
export type ForkRatedUpdate = typeof ForkRatedUpdate.Type;

/** What the user last said of a kind of news, or of all of a bot's. Clients place updates by it. */
export const ForkUpdateVerdict = Schema.Struct({
  botId: TrimmedNonEmptyString,
  /** Absent for everything the bot sends. */
  kind: Schema.optional(TrimmedNonEmptyString),
  /** `more`, `less` or `lower`. */
  verdict: TrimmedNonEmptyString,
  at: IsoDateTime,
});
export type ForkUpdateVerdict = typeof ForkUpdateVerdict.Type;

/** What a report keeps of updates. No client gets it with a thread. */
export const ForkBotReportUpdateFields = {
  /** What the bot told the user and they have not acknowledged, oldest first. */
  updates: Schema.optional(Schema.Array(ForkBotUpdate)),
  /**
   * Ids of acknowledged entries, so reporting one again changes nothing. An entry its story has
   * moved on from is not among them: the story can return to it, and that is news.
   */
  seenUpdates: Schema.optional(Schema.Array(Schema.String)),
  /** The last acknowledged updates, for undo and for a story that moves on. */
  pastUpdates: Schema.optional(Schema.Array(ForkBotUpdate)),
  /** Acknowledged updates the user wants more or less of, oldest rating first. Every bot reads them. */
  ratedUpdates: Schema.optional(Schema.Array(ForkRatedUpdate)),
  /** Apart from the ratings: a server from before it would refuse a third rating, and the report. */
  loweredUpdates: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: TrimmedNonEmptyString,
        kinds: RowFields.kinds,
        botId: TrimmedNonEmptyString,
        at: IsoDateTime,
      }),
    ),
  ),
};

type Kept = Pick<ForkBotReport, keyof typeof ForkBotReportUpdateFields>;

const forkUpdateStory = (update: Pick<ForkBotUpdate, "id" | "story">) => update.story ?? update.id;

const UPDATE_KEY = "update:";
/** What names an update where a request's id would go: to open it, ask about it or answer it. */
export const forkUpdateKey = (update: Pick<ForkBotUpdate, "id" | "story">) =>
  `${UPDATE_KEY}${forkUpdateStory(update)}`;
export const isForkUpdateKey = (key: string) => key.startsWith(UPDATE_KEY);
const byKey = (key: string) => (update: ForkBotUpdate) => forkUpdateKey(update) === key;

/** The kind a rating is about: the one the user picked, or else the main one. */
export const forkRatedKind = (
  update: Pick<ForkBotUpdate, "kinds">,
  reason?: string,
): string | undefined =>
  reason !== undefined && update.kinds?.includes(reason) ? reason : update.kinds?.[0];

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** Links stay when they lead to the web. Pictures and HTML go: an update has one checked detail. */
export const forkUpdateBody = (body: string) =>
  body
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<(?!https?:\/\/)\/?[a-z!][^>]*>/gi, "")
    .replace(/\[([^\]]*)\]\((?!https?:\/\/)[^)]*\)/gi, "$1")
    .trim();

/** `Refunds: -$1,260` as its two parts. A line without a colon is all label. */
export const forkPaymentLine = (line: string) => {
  const [, label = line, value = ""] = /^([^:]*):\s+(.*)$/s.exec(line) ?? [];
  return { label: label.trim(), value: value.trim() };
};

/** The same news sent again has the same id. In a story, new words under an old headline are news. */
export function forkUpdateId(
  update: Pick<ForkBotUpdateInput, "text" | "url" | "story" | "body">,
): string {
  const said = [oneLine(update.text).toLowerCase(), update.url ?? null];
  return canonicalJsonDigest(update.story ? [...said, update.story, update.body ?? null] : said);
}

const optional = <T extends object>(fields: T) =>
  Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0),
    ),
  ) as { [K in keyof T]?: Exclude<T[K], undefined> };

const without = <T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> => {
  const rest = { ...value };
  for (const key of keys) delete rest[key];
  return rest;
};

const entryOf = ({ id, text: said, at }: ForkBotUpdate) => ({ id, text: said, at });

const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
const storyBytes = ({ talk: _talk, ...story }: ForkBotUpdate) => bytesOf(story);

/** Shortens what updates said before, oldest first, and then forgets read ones. Never an unread one. */
function withinStoryLimit(kept: Kept): Kept {
  const updates = [...(kept.updates ?? [])];
  let past = [...(kept.pastUpdates ?? [])];
  let total = [...updates, ...past].reduce((sum, story) => sum + storyBytes(story), 0);
  for (const stories of [past, updates])
    for (const [index, story] of stories.entries()) {
      if (total <= STORY_BYTES || !story.earlier) continue;
      const short = without(story, "earlier");
      total -= storyBytes(story) - storyBytes(short);
      stories[index] = short;
    }
  while (total > STORY_BYTES && past.length) {
    total -= storyBytes(past[0]!);
    past = past.slice(1);
  }
  return {
    ...kept,
    ...(kept.updates ? { updates } : {}),
    ...(kept.pastUpdates ? { pastUpdates: past } : {}),
  };
}

/** Drops the oldest words over the limit, and never the newest. */
function withinTalkLimit(kept: Kept): Kept {
  const stories = [...(kept.pastUpdates ?? []), ...(kept.updates ?? [])];
  const room = Math.min(
    FORK_UPDATE_TALK_BYTES,
    FORK_UPDATE_BYTES - stories.reduce((sum, story) => sum + storyBytes(story), 0),
  );
  const said = stories
    .flatMap(({ talk }) => talk?.messages ?? [])
    .sort((left, right) => right.at.localeCompare(left.at));
  let total = 0;
  const dropped = new Set(
    said.filter((message, index) => {
      total += bytesOf(message);
      return index > 0 && total > room;
    }),
  );
  if (!dropped.size) return kept;
  const trim = (update: ForkBotUpdate): ForkBotUpdate =>
    update.talk?.messages.some((message) => dropped.has(message))
      ? {
          ...update,
          talk: {
            ...update.talk,
            messages: update.talk.messages.filter((message) => !dropped.has(message)),
          },
        }
      : update;
  return {
    ...kept,
    ...(kept.updates ? { updates: kept.updates.map(trim) } : {}),
    ...(kept.pastUpdates ? { pastUpdates: kept.pastUpdates.map(trim) } : {}),
  };
}

const withinLimits = (kept: Kept) => withinTalkLimit(withinStoryLimit(kept));

/** The newest unread updates. One the bot still owes an answer on goes last. */
function newest(updates: readonly ForkBotUpdate[]): readonly ForkBotUpdate[] {
  const kept = [...updates];
  while (kept.length > MAX_UPDATES)
    kept.splice(
      Math.max(
        0,
        kept.findIndex(({ talk }) => !talk?.waitingSince),
      ),
      1,
    );
  return kept;
}

/** The report with what it keeps of updates replaced, and nothing left behind that is empty. */
const replaced = (report: ForkBotReport, change: Kept): ForkBotReport => {
  const next = { ...report, ...change };
  const kept = withinLimits(next);
  return {
    ...without(report, "updates", "seenUpdates", "pastUpdates", "ratedUpdates", "loweredUpdates"),
    ...optional({
      updates: kept.updates,
      seenUpdates: next.seenUpdates?.slice(-MAX_SEEN),
      pastUpdates: kept.pastUpdates,
      ratedUpdates: next.ratedUpdates?.slice(-MAX_RATED),
      loweredUpdates: next.loweredUpdates?.slice(-MAX_RATED),
    }),
  } as ForkBotReport;
};

/** What a report keeps of updates once its bot sent these. A story's news goes on top of the story. */
export function addForkUpdates(
  sent: readonly ForkBotUpdateSent[],
  now: DateTime.Utc,
  previous: ForkBotReport | null | undefined,
): Kept {
  const at = DateTime.formatIso(now);
  let updates = [...(previous?.updates ?? [])];
  let past = [...(previous?.pastUpdates ?? [])];
  let seen = [...(previous?.seenUpdates ?? [])];
  const entries = sent.map((entry) => ({ ...entry, id: entry.id ?? forkUpdateId(entry) }));
  for (const [index, { id, content, detail, ...said }] of entries.entries()) {
    const holds = optional({ content, detail });
    if (updates.some((update) => update.id === id)) {
      // Sent again with the file that failed the first time.
      updates = updates.map((update) => (update.id === id ? { ...update, ...holds } : update));
      continue;
    }
    const { story } = said;
    const same = (update: ForkBotUpdate) =>
      story !== undefined && forkUpdateStory(update) === story;
    const current = updates.find(same);
    const prior = current ?? past.find(same);
    // Nothing new: it was read, or it is old and this report goes on to what its story already says.
    const old = seen.includes(id) || prior?.earlier?.some((entry) => entry.id === id);
    const goesOn = entries.slice(index + 1).some((entry) => entry.id === prior?.id);
    if (prior ? prior.id === id || (old && goesOn) : old) continue;
    seen = seen.filter((known) => known !== id && known !== prior?.id);
    updates = updates.filter((update) => !same(update));
    past = past.filter((update) => !same(update));
    updates.push({
      ...optional({
        ...without(said, "text"),
        earlier:
          prior &&
          [entryOf(prior), ...(prior.earlier ?? [])]
            .filter((entry) => entry.id !== id)
            .slice(0, MAX_EARLIER),
        talk: prior?.talk,
        lowered: current?.lowered,
      }),
      ...holds,
      id,
      text: oneLine(said.text),
      at,
    });
  }
  return withinLimits(
    optional({
      updates: newest(updates),
      seenUpdates: seen.slice(-MAX_SEEN),
      pastUpdates: past,
      ratedUpdates: previous?.ratedUpdates,
      loweredUpdates: previous?.loweredUpdates,
    }),
  );
}

/** Only the user acknowledges an update. An id that is no longer the newest of its story does nothing. */
export function clearForkUpdates(report: ForkBotReport, ids: ReadonlySet<string>): ForkBotReport {
  const cleared = (report.updates ?? []).filter(({ id }) => ids.has(id));
  if (!cleared.length) return report;
  return replaced(report, {
    updates: report.updates!.filter(({ id }) => !ids.has(id)),
    seenUpdates: [...(report.seenUpdates ?? []), ...cleared.map(({ id }) => id)],
    // Cleared together, they can come back together.
    pastUpdates: [...(report.pastUpdates ?? []), ...cleared].slice(
      -Math.max(MAX_PAST, cleared.length),
    ),
  });
}

const unread = (report: ForkBotReport, back: readonly ForkBotUpdate[]): Kept => {
  const ids = new Set(back.map(({ id }) => id));
  return {
    updates: newest(
      [...(report.updates ?? []).filter(({ id }) => !ids.has(id)), ...back].sort((left, right) =>
        left.at.localeCompare(right.at),
      ),
    ),
    seenUpdates: (report.seenUpdates ?? []).filter((id) => !ids.has(id)),
    pastUpdates: (report.pastUpdates ?? []).filter(({ id }) => !ids.has(id)),
  };
};

/** Takes Got it back. A story that moved on since is unread already. */
export function restoreForkUpdates(report: ForkBotReport, ids: ReadonlySet<string>): ForkBotReport {
  const back = (report.pastUpdates ?? []).filter(({ id }) => ids.has(id));
  return back.length ? replaced(report, unread(report, back)) : report;
}

/** Lower priority: it stays unread, and later ones of its kind from this bot start out lower too. */
export function lowerForkUpdate(
  report: ForkBotReport,
  change: {
    readonly botId: string;
    readonly updateId: string;
    readonly undo?: boolean | undefined;
  },
  now: DateTime.Utc,
): ForkBotReport {
  const { botId, updateId, undo } = change;
  const update = report.updates?.find(({ id }) => id === updateId);
  const others = (report.loweredUpdates ?? []).filter(({ id }) => id !== updateId);
  const known = others.length !== (report.loweredUpdates?.length ?? 0);
  if (undo ? !known && !update?.lowered : !update || update.lowered) return report;
  return replaced(report, {
    updates: (report.updates ?? []).map((entry) =>
      entry.id !== updateId
        ? entry
        : undo
          ? without(entry, "lowered")
          : { ...entry, lowered: true as const },
    ),
    loweredUpdates: undo
      ? others
      : [
          ...others,
          {
            id: updateId,
            ...(update!.kinds ? { kinds: update!.kinds } : {}),
            botId,
            at: DateTime.formatIso(now),
          },
        ],
  });
}

/**
 * Rates an update, which acknowledges it, or changes the rating it has. Null takes the rating back
 * and leaves the update unread again. An update another device already cleared cannot be rated.
 */
export function rateForkUpdate(
  report: ForkBotReport,
  change: {
    readonly botId: string;
    readonly updateId: string;
    readonly rating: ForkUpdateRating | null;
    readonly reason?: string | undefined;
    readonly scope?: string | undefined;
  },
  now: DateTime.Utc,
): ForkBotReport {
  const { botId, updateId, rating, reason, scope } = change;
  const rated = report.ratedUpdates?.find(({ id }) => id === updateId);
  const others = (report.ratedUpdates ?? []).filter(({ id }) => id !== updateId);
  const past = report.pastUpdates?.find(({ id }) => id === updateId);
  if (rating === null) {
    if (!rated) return report;
    const back = past ?? without(rated, "botId", "rating", "reason", "scope", "ratedAt");
    // Its story moved on, or came back to it, and that news is unread.
    const superseded =
      !past &&
      report.updates?.some(
        (update) => update.id === updateId || update.earlier?.some(({ id }) => id === updateId),
      );
    return replaced(report, {
      ...(superseded ? {} : unread(report, [back])),
      ratedUpdates: others,
    });
  }
  const update = rated ?? report.updates?.find(({ id }) => id === updateId);
  if (!update) return report;
  return replaced(clearForkUpdates(report, new Set([updateId])), {
    ratedUpdates: [
      ...others,
      {
        ...optional({ url: update.url, kinds: update.kinds, reason, scope }),
        ...entryOf(update),
        botId,
        rating,
        ratedAt: DateTime.formatIso(now),
      },
    ],
  });
}

/** What a report says of the kinds of news the user wants. Without a kind there is nothing to match. */
export const forkUpdateVerdicts = (report: Kept): readonly ForkUpdateVerdict[] => [
  ...(report.ratedUpdates ?? []).flatMap((update): ForkUpdateVerdict[] => {
    const { botId, rating: verdict, ratedAt: at, scope, reason } = update;
    if (scope === "bot") return [{ botId, verdict, at }];
    const kind = forkRatedKind(update, reason);
    return kind ? [{ botId, kind, verdict, at }] : [];
  }),
  ...(report.loweredUpdates ?? []).flatMap((update): ForkUpdateVerdict[] => {
    const kind = forkRatedKind(update);
    return kind ? [{ botId: update.botId, kind, verdict: "lower", at: update.at }] : [];
  }),
];

/** The entries whose saved content a report still points at. */
export const forkUpdateContentIds = (report: Kept | null | undefined): ReadonlySet<string> =>
  new Set(
    [...(report?.updates ?? []), ...(report?.pastUpdates ?? [])].flatMap(({ id, earlier }) => [
      id,
      ...(earlier ?? []).map((entry) => entry.id),
    ]),
  );

/** The update a key names, unread or among the last read. */
export const findForkUpdate = (
  report: Kept | null | undefined,
  key: string,
): ForkBotUpdate | undefined =>
  report?.updates?.find(byKey(key)) ?? report?.pastUpdates?.find(byKey(key));

/**
 * Puts a new exchange on an update. A read one comes back unread when the user asks about it or its
 * bot has news on it, and stays read for anything else, such as the end of the run that cleared it.
 */
export function talkedForkUpdate(
  report: ForkBotReport,
  key: string,
  talk: ForkInboxTalk,
): ForkBotReport {
  const update = findForkUpdate(report, key);
  if (!update) return report;
  const next = {
    ...update,
    talk: {
      ...talk,
      messages: talk.messages.map((message) =>
        message.text.length > MAX_TALK_TEXT
          ? { ...message, text: `${message.text.slice(0, MAX_TALK_TEXT - 1)}…` }
          : message,
      ),
    },
  };
  const put = (entry: ForkBotUpdate) => (entry === update ? next : entry);
  if (report.updates?.includes(update))
    return replaced(report, { updates: report.updates.map(put) });
  return replaced(
    report,
    talk.waitingSince || talk.news
      ? unread(report, [next])
      : { pastUpdates: report.pastUpdates!.map(put) },
  );
}

/** A row as the list carries it. */
export function forkUpdateRow(update: ForkBotUpdate) {
  const { content: _content, earlier: _earlier, talk, ...row } = update;
  if (!talk) return row;
  const { id, waitingSince, news } = talk;
  return { ...row, talk: { id, ...optional({ waitingSince, news }) } };
}

/** Changes with where updates stand, so a client knows to read the list again. */
export function forkUpdateState(report: Kept): string | undefined {
  const marks = (report.updates ?? []).flatMap(({ lowered, talk }, index) => [
    ...(lowered ? [`l${index}`] : []),
    ...(talk
      ? [`${index}:${talk.messages.length}${talk.waitingSince ? "w" : ""}${talk.news ?? ""}`]
      : []),
  ]);
  return marks.length ? marks.join(",") : undefined;
}
