import * as DateTime from "effect/DateTime";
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

it("puts an open decision where its agent last asked it, and nothing where it was before", () => {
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
  expect(ids(placed)).toEqual(["first", "second", "third", "venue", "fourth"]);
  // It is part of the turn it was asked in.
  expect(placed[3]).toMatchObject({ createdAt: at(7), entry: { runId: "two" } });
  expect(placeForkRequests(entries)).toBe(placed);
  // Every streamed word places them again, and an unchanged row must stay the same one.
  expect(placeForkRequests([...entries])[3]).toBe(placed[3]);
});

const ended = (minute: number, more: object = {}) => ({
  status: "completed",
  completedAt: DateTime.makeUnsafe(at(minute)),
  questionAnswer: { answers: {} },
  ...more,
});
const barn = version(1, "Book the barn?", 2);

it("puts a question that is over where it was over, and an open or a provider's own where it is", () => {
  const order = (more: object, pressed?: string) =>
    ids(placeForkRequests(chat(asked([barn], more)), [], pressed));
  const late = ["first", "venue:asked", "second", "third", "venue", "fourth"];
  expect(order(ended(7))).toEqual(late);
  expect(order({ status: "cancelled", completedAt: DateTime.makeUnsafe(at(7)) })).toEqual(late);
  for (const entries of [
    chat(asked([barn])),
    chat(asked([version(1, "Deploy?", 2, { forkRevision: undefined })], ended(7))),
    chat(message("plain", 2, "one")),
  ])
    expect(placeForkRequests(entries)).toBe(entries);
});

it("places an answer by its press until the server has it, and does not move it then", () => {
  const press = (iso: string) => `fork:inbox:venue:0\t${iso}`;
  const line = (entries: readonly TimelineEntry[], pressed = "") =>
    placeForkRequests(entries, [], pressed).find(({ id }) => id === "item:fork:inbox:venue:0")!;
  const open = chat(asked([barn]));
  const pressed = press(at(7));
  expect(line(open, pressed).createdAt).toBe(at(7));
  // Undo.
  expect(placeForkRequests(open)).toBe(open);
  const accepted = { completedAt: DateTime.makeUnsafe("2026-01-01T00:07:06.000Z") };
  expect(line(chat(asked([barn], ended(7, accepted))), pressed).createdAt).toBe(at(7));
  // Sent when the connection was back, or by a clock that runs ahead.
  expect(line(chat(asked([barn], ended(9))), pressed).createdAt).toBe(at(9));
  expect(line(chat(asked([barn], ended(7))), press(at(9))).createdAt).toBe(at(7));
});

it("draws a bot's item where it was opened, until the thread has it", () => {
  const item = {
    id: "bot",
    type: "user_input_request",
    threadId: "t",
    questions: [version(1, "Renew?", 4)],
  };
  const request = { requestId: "bot", questions: item.questions };
  const read = { item, request, openedAt: at(7) } as unknown as ForkReadItem;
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
  // One of another thread that was answered here is a line where that happened.
  const closed = { ...item, status: "completed", completedAt: DateTime.makeUnsafe(at(3)) };
  const over = { ...read, item: closed } as unknown as ForkReadItem;
  expect(ids(placeForkRequests(entries, [over])).indexOf("bot")).toBeLessThan(
    ids(placeForkRequests(entries, [read])).indexOf("bot"),
  );
  const answered = [...entries, { ...entries[0]!, id: "bot" }];
  expect(placeForkRequests(answered, [read])).toBe(answered);
});
