import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxPullRequestRef } from "@t3tools/contracts/forkInboxFacts";
import type { ForkInboxHistoryRow, ForkInboxRow } from "@t3tools/contracts/forkInboxList";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import { readAskedAbout, readFollowedBy } from "../orchestration-v2/forkFollowedRequests.ts";
import type { FollowedRequest } from "../orchestration-v2/ForkInboxFollowers.ts";
import { makeForkInboxIndex } from "../orchestration-v2/ForkInboxIndex.ts";

type OpenRequest = ForkInboxRow & { readonly thread: string };

export interface ForkCrossThreadQuestionInput {
  readonly header?: string | undefined;
  readonly title?: string | undefined;
  readonly question: string;
  readonly pullRequest?: { readonly repository: string; readonly number: number } | undefined;
}

export interface ForkCrossThreadMatch {
  readonly title: string;
  readonly thread: string;
  readonly state: "open" | "answered";
  readonly date: string;
}

const STOPWORDS = new Set([
  "about",
  "after",
  "again",
  "allow",
  "already",
  "approve",
  "before",
  "below",
  "between",
  "change",
  "check",
  "confirm",
  "could",
  "create",
  "decide",
  "draft",
  "from",
  "have",
  "into",
  "keep",
  "main",
  "make",
  "merge",
  "milad",
  "need",
  "next",
  "open",
  "option",
  "please",
  "question",
  "ready",
  "recommended",
  "reply",
  "request",
  "review",
  "send",
  "ship",
  "should",
  "that",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "thread",
  "today",
  "update",
  "user",
  "want",
  "what",
  "when",
  "where",
  "which",
  "while",
  "will",
  "with",
  "would",
  "your",
]);

const ANSWERED_OUTCOMES = new Set(["answered", "done", "settled", "sent"]);
const PR_REF_RE = /\b([a-z0-9_.-]+\/[a-z0-9_.-]+)#(\d+)\b/gi;

const tokenize = (text: string): ReadonlySet<string> => {
  const tokens = new Set<string>();
  for (const match of text.toLowerCase().matchAll(/[a-z0-9]{4,}/g)) {
    const word = match[0];
    if (!STOPWORDS.has(word)) tokens.add(word);
  }
  return tokens;
};

const prRefs = (
  text: string,
  pullRequest?: { readonly repository: string; readonly number: number } | undefined,
): ReadonlySet<string> => {
  const refs = new Set<string>();
  if (pullRequest) refs.add(`${pullRequest.repository.toLowerCase()}#${pullRequest.number}`);
  for (const match of text.matchAll(PR_REF_RE)) {
    refs.add(`${match[1]!.toLowerCase()}#${match[2]}`);
  }
  return refs;
};

const candidateMatches = (
  askedTokens: ReadonlySet<string>,
  askedPrs: ReadonlySet<string>,
  candidateTitle: string,
): boolean => {
  const candidatePrs = prRefs(candidateTitle);
  for (const ref of askedPrs) {
    if (candidatePrs.has(ref)) return true;
  }
  if (askedTokens.size < 3) return false;
  const candidateTokens = tokenize(candidateTitle);
  if (candidateTokens.size < 3) return false;
  let shared = 0;
  for (const token of askedTokens) {
    if (candidateTokens.has(token)) shared += 1;
  }
  return shared >= 3 && shared / Math.min(askedTokens.size, candidateTokens.size) >= 0.5;
};

/** Pure cross-thread overlap detector. Advisory only; never refuses or counts as authorization. */
export function findCrossThreadMatches(input: {
  readonly threadId: ThreadId;
  readonly questions: ReadonlyArray<ForkCrossThreadQuestionInput>;
  readonly open: ReadonlyArray<
    Pick<ForkInboxRow, "threadId" | "category" | "title" | "createdAt"> & {
      readonly thread: string;
    }
  >;
  readonly history: ReadonlyArray<
    Pick<ForkInboxHistoryRow, "threadId" | "category" | "title" | "outcome" | "closedAt"> & {
      readonly thread: string;
    }
  >;
}): ReadonlyArray<ForkCrossThreadMatch> {
  const candidates: ReadonlyArray<{
    readonly title: string;
    readonly thread: string;
    readonly state: "open" | "answered";
    readonly date: string;
  }> = [
    ...input.open
      .filter((row) => row.threadId !== input.threadId && row.category !== "access")
      .map((row) => ({
        title: row.title,
        thread: row.thread || row.threadId,
        state: "open" as const,
        date: row.createdAt.slice(0, 10),
      })),
    ...input.history
      .filter(
        (row) =>
          row.threadId !== input.threadId &&
          row.category !== "access" &&
          ANSWERED_OUTCOMES.has(row.outcome),
      )
      .map((row) => ({
        title: row.title,
        thread: row.thread || row.threadId,
        state: "answered" as const,
        date: row.closedAt.slice(0, 10),
      })),
  ];
  if (candidates.length === 0) return [];

  const matches: ForkCrossThreadMatch[] = [];
  const seen = new Set<string>();
  for (const question of input.questions) {
    const combined = [question.title, question.header, question.question].filter(Boolean).join(" ");
    const askedTokens = tokenize(combined);
    const askedPrs = prRefs(combined, question.pullRequest);
    for (const candidate of candidates) {
      const dedupeKey = `${candidate.state}\n${candidate.thread}\n${candidate.title}`;
      if (seen.has(dedupeKey)) continue;
      if (!candidateMatches(askedTokens, askedPrs, candidate.title)) continue;
      seen.add(dedupeKey);
      matches.push(candidate);
      if (matches.length >= 2) return matches;
    }
  }
  return matches;
}

export function formatCrossThreadAdvisory(matches: ReadonlyArray<ForkCrossThreadMatch>): string {
  if (matches.length === 0) return "";
  const lines = matches.map(
    (match) =>
      `"${match.title}" ${match.state === "open" ? "is open" : "was answered"} in "${match.thread}" (${match.date})`,
  );
  return ` Possible overlap in another thread (advisory only; never counts as a yes): ${lines.join("; ")}.`;
}

/** fork: inbox. What every thread on this machine has in the user's Inbox, with the thread's title. */
export class ForkOpenRequests extends Context.Reference<{
  readonly list: Effect.Effect<ReadonlyArray<OpenRequest>, { readonly message: string }>;
  readonly related: (input: {
    readonly threadId: ThreadId;
    readonly questions: ReadonlyArray<ForkCrossThreadQuestionInput>;
  }) => Effect.Effect<ReadonlyArray<ForkCrossThreadMatch>>;
  /** Open requests of any thread that name one of these pull requests. None when it cannot tell. */
  readonly askedAbout: (
    pullRequests: ReadonlyArray<ForkInboxPullRequestRef>,
  ) => Effect.Effect<ReadonlyArray<FollowedRequest>>;
  readonly followedBy: (threadId: ThreadId) => Effect.Effect<ReadonlyArray<FollowedRequest>>;
}>("t3/mcp/ForkOpenRequests", {
  defaultValue: () => ({
    list: Effect.succeed([]),
    related: () => Effect.succeed([]),
    askedAbout: () => Effect.succeed([]),
    followedBy: () => Effect.succeed([]),
  }),
}) {}

export const layer = Layer.effect(
  ForkOpenRequests,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const index = yield* makeForkInboxIndex;
    const loadTitles = (threadIds: ReadonlyArray<ThreadId>) => {
      const unique = [...new Set(threadIds)];
      if (unique.length === 0) return Effect.succeed(new Map<string, string>());
      return sql<{ readonly id: string; readonly title: string }>`
        SELECT thread_id AS id, json_extract(payload_json, '$.title') AS title
        FROM orchestration_v2_projection_threads
        WHERE ${sql.in("thread_id", unique)}`.pipe(
        Effect.map((rows) => new Map(rows.map(({ id, title }) => [id, title]))),
      );
    };
    const listOpen = Effect.gen(function* () {
      const { rows } = yield* index.list();
      if (rows.length === 0) return [];
      const titles = yield* loadTitles(rows.map(({ threadId }) => threadId));
      return rows.map((row) => ({ ...row, thread: titles.get(row.threadId) ?? "" }));
    }).pipe(Effect.mapError(() => ({ message: "Could not read the Inbox." })));

    const orNone = Effect.catchCause((cause: Cause.Cause<unknown>) =>
      Effect.logWarning("inbox: could not read who waits for what", { cause }).pipe(
        Effect.as<ReadonlyArray<FollowedRequest>>([]),
      ),
    );
    return ForkOpenRequests.of({
      list: listOpen,
      askedAbout: Effect.fn("ForkOpenRequests.askedAbout")(function* (pullRequests) {
        return yield* readAskedAbout(sql, pullRequests).pipe(NodeSqliteClient.readOnly, orNone);
      }),
      followedBy: Effect.fn("ForkOpenRequests.followedBy")(function* (threadId) {
        return yield* readFollowedBy(sql, threadId).pipe(NodeSqliteClient.readOnly, orNone);
      }),
      related: Effect.fn("ForkOpenRequests.related")(
        function* (input) {
          const [{ rows: openRows }, { rows: historyRows }] = yield* Effect.all([
            index.list(),
            index.history(),
          ]);
          const titles = yield* loadTitles([
            ...openRows.map(({ threadId }) => threadId),
            ...historyRows.map(({ threadId }) => threadId),
          ]);
          return findCrossThreadMatches({
            threadId: input.threadId,
            questions: input.questions,
            open: openRows.map((row) => ({ ...row, thread: titles.get(row.threadId) ?? "" })),
            history: historyRows.map((row) => ({ ...row, thread: titles.get(row.threadId) ?? "" })),
          });
        },
        Effect.orElseSucceed(() => []),
      ),
    });
  }),
);
