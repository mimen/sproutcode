import { expect, it } from "vite-plus/test";
import type { ForkReadItem } from "./components/chat/forkOpenedItems";
import { placeForkRequests } from "./forkRequestEntries";
import type { TimelineEntry } from "./session-logic";

const at = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`;
const message = (id: string, minute: number, runId: string) =>
  ({
    id,
    kind: "message",
    createdAt: at(minute),
    message: { id, role: "assistant", text: id, runId },
  }) as unknown as TimelineEntry;
const version = (revision: number, question: string, minute: number, more: object = {}) => ({
  id: `decision-${revision}`,
  header: "Venue",
  question,
  forkRevision: revision,
  forkContext: `Take ${revision}.\n\nMore about it.`,
  forkAuthor: { driver: "codex", at: at(minute) },
  options: [{ label: "Yes", description: "Go" }],
  ...more,
});
const asked = (versions: readonly object[], more: object = {}) => {
  const id = "item:fork:inbox:venue:0";
  const item = {
    id,
    type: "user_input_request",
    requestId: "fork:inbox:venue:0",
    responseMode: "message",
    status: "waiting",
    questions: versions.slice(-1),
    forkPriorQuestions: versions.slice(0, -1),
    ...more,
  };
  const entry = { id, createdAt: at(2), runId: "one", projectedItem: { item } };
  return { id, kind: "work", createdAt: at(2), entry } as unknown as TimelineEntry;
};
const chat = (request: TimelineEntry) => [
  message("first", 1, "one"),
  request,
  message("second", 3, "one"),
  message("third", 6, "two"),
  message("fourth", 9, "two"),
];
const ids = (entries: readonly TimelineEntry[]) =>
  entries.map(({ id }) => id.replace("item:fork:inbox:venue:0", "venue"));

it("leaves each replaced decision where it was asked and the current one where it was rewritten", () => {
  const entries = chat(
    asked([
      version(1, "Book the barn?", 2),
      // The same question in other words around it is a small edit.
      version(2, "Book the barn?", 4, { forkContext: "It holds eighty.\n\nNot ninety." }),
      version(3, "Book the loft?", 5),
      version(4, "Book the loft?", 7, { options: [{ label: "Pay $300", description: "Go" }] }),
      version(5, "Book the loft?", 8, { options: [{ label: "Pay $300", description: "Now" }] }),
    ]),
  );
  const placed = placeForkRequests(entries);
  expect(ids(placed)).toEqual([
    "first",
    "venue:v2",
    "second",
    "venue:v3",
    "third",
    "venue",
    "fourth",
  ]);
  const current = placed[5]!;
  // It is part of the turn it was asked in, which must not be cut in two.
  expect(current).toMatchObject({ createdAt: at(7), entry: { runId: "two" } });
  // Every streamed word places them again, and an unchanged row must stay the same one.
  expect(placeForkRequests(entries)[5]).toBe(current);
});

it("changes nothing without another decision, and lets a withdrawn request list its own versions", () => {
  const edited = [version(1, "Book the barn?", 2), version(2, "Book the barn?", 7)];
  const rewritten = [version(1, "Book the barn?", 2), version(2, "Book the loft?", 7)];
  for (const entries of [
    chat(asked(edited)),
    chat(asked(rewritten, { status: "cancelled" })),
    chat(message("plain", 2, "one")),
  ])
    expect(placeForkRequests(entries)).toBe(entries);
});

it("keeps what was replaced when the question that is open now sits on the composer", () => {
  const short = version(2, "Book the loft?", 7, { forkContext: "It holds sixty." });
  const placed = placeForkRequests(chat(asked([version(1, "Book the barn?", 2), short])));
  expect(ids(placed)).toEqual(["first", "venue:v1", "second", "third", "fourth"]);
});

it("draws a bot's item where it was opened, until the thread has it", () => {
  const item = { id: "bot", threadId: "t", questions: [version(1, "Renew?", 4)] };
  const read = { item, request: {}, openedAt: at(7) } as unknown as ForkReadItem;
  const entries = chat(message("plain", 2, "one"));
  expect(ids(placeForkRequests(entries, [read]))).toEqual([
    "first",
    "plain",
    "second",
    "third",
    "bot",
    "fourth",
  ]);
  expect(placeForkRequests(entries, [{ ...read, openedAt: null }])).toBe(entries);
  const answered = [...entries, { ...entries[0]!, id: "bot" }];
  expect(placeForkRequests(answered, [read])).toBe(answered);
});
