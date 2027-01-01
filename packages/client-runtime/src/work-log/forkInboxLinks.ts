import { msg, mSource, type M } from "gt-i18n";
import { forkInboxHistory } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2TurnItem,
  OrchestrationV2Actor,
  OrchestrationV2UserInputQuestion,
  OrchestrationV2ProjectedTurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

type Row = OrchestrationV2ProjectedTurnItem;

/** The work each answered question led to, with its question, so that it stays out of the folds. */
export function forkInboxWork(rows: readonly Row[]) {
  const asked = new Map<Row, Row>();
  const origins = new Map<string, Row>();
  for (const row of rows) {
    const { item } = row;
    if (row.visibility !== "local" || item.threadId !== row.sourceThreadId) continue;
    if (
      item.type === "user_input_request" &&
      item.questions[0]?.forkRevision &&
      item.questionAnswer?.requestId === item.requestId &&
      item.requestId.startsWith("fork:inbox:")
    ) {
      if (item.forkWork) origins.set(item.forkWork.itemId, row);
    } else if (item.type === "command_execution" || item.type === "file_change") {
      const ask = origins.get(item.id);
      if (
        ask?.sourceThreadId === row.sourceThreadId &&
        ask.item.type === "user_input_request" &&
        ask.item.forkWork?.kind === item.type
      )
        asked.set(row, ask);
    }
  }
  return asked;
}

function forkInboxAuthor(source: OrchestrationV2UserInputQuestion["forkAuthor"]) {
  if (!source) return undefined;
  const driver = source.driver;
  switch (String(driver)) {
    case "claudeAgent":
      return "Claude";
    case "codex":
      return "Codex";
    case "antigravity":
      return "Antigravity";
    default:
      return driver.charAt(0).toUpperCase() + driver.slice(1);
  }
}
function forkInboxActor(actor: OrchestrationV2Actor | undefined, resolve: M = mSource) {
  switch (actor) {
    case "system":
      return "T3";
    case "agent":
      return resolve(msg`Agent`);
    default:
      return undefined;
  }
}
export function forkInboxDetail(
  item: OrchestrationV2TurnItem,
  resolve: M = mSource,
  mode: "history" | "copy" = "history",
) {
  const record = forkInboxHistory(item);
  if (!record) return undefined;
  const stamp = (version: number | undefined, author: typeof record.author) =>
    [
      "v" + version,
      forkInboxAuthor(author),
      author?.at && DateTime.toDateUtc(DateTime.makeUnsafe(author.at)).toLocaleString(),
    ]
      .filter(Boolean)
      .join(" · ");
  const actor = forkInboxActor(record.resolvedBy, resolve);
  return [
    ...record.revisions.map(({ version, author, lines }) =>
      [stamp(version, author), ...lines].join("\n"),
    ),
    record.author && stamp(record.version, record.author),
    record.detailTitle !== record.question ? record.detailTitle : undefined,
    record.question,
    record.context,
    record.options.join("\n"),
    record.reason,
    (record.answer || item.completedAt) &&
      [
        actor,
        record.answer,
        item.completedAt && DateTime.toDateUtc(item.completedAt).toLocaleString(),
      ]
        .filter(Boolean)
        .join(" · "),
    mode === "history" &&
      record.work &&
      [
        forkInboxAuthor(record.work),
        DateTime.toDateUtc(DateTime.makeUnsafe(record.work.at)).toLocaleString(),
      ].join(" · "),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function forkInboxWorkDetail(item: OrchestrationV2TurnItem) {
  if (
    item.type !== "user_input_request" ||
    !item.forkWork ||
    item.questionAnswer?.requestId !== item.requestId
  )
    return undefined;
  const work = item.forkWork;
  return [forkInboxAuthor(work), work.at, work.summary].join(" · ");
}
