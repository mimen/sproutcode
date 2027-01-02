import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { type ForkInboxView, viewForkInbox } from "./forkInboxAtoms.ts";
import {
  FORK_INBOX_FOLDERS,
  forkInboxAt,
  forkInboxFiledIn,
  forkInboxFolders,
  forkInboxGroupKind,
  type ForkInboxPlace,
  forkInboxPlace,
  forkInboxPlaceColor,
  forkInboxPlaceCount,
  isForkInboxMixed,
} from "./forkInboxFolders.ts";
import type { ForkInboxEntry, ForkInboxUpdateEntry } from "./forkInboxList.ts";
import { forkInboxPhoneRows } from "./forkInboxPhoneStream.ts";
import { placeForkInbox } from "./forkInboxUpdates.ts";

const NOW = Date.parse("2027-01-11T12:00:00");
const row = (key: string, category: string, facts: Partial<ForkInboxEntry> = {}) =>
  ({
    environmentId: EnvironmentId.make("mini"),
    threadId: ThreadId.make("bot"),
    botId: "bot",
    key,
    type: "question",
    title: key,
    category,
    createdAt: "2027-01-01T12:00:00.000Z",
    ...facts,
  }) as ForkInboxEntry;
const nothing = { open: [], bots: [], snoozed: [], waiting: [], updates: [], briefings: [] };
const inbox = {
  ...nothing,
  open: [
    row("pick", "decision"),
    row("when", "date"),
    row("made-up", "kind-of-a-later-server"),
    row("pay", "payment", { due: "2027-01-11" }),
    row("budget", "money"),
    row("password", "security"),
    row("login", "access", { type: "secret" }),
    row("text", "message", { type: "draft", via: "imessage", due: "2027-01-11" }),
    // Its bot asks something first, so the server calls it a question.
    row("held-mail", "decision", { type: "draft", sendsBy: "gmail" }),
    row("blast", "message", { sendsBy: "mass" }),
    row("whatsapp", "message", { sendsBy: "whatsapp" }),
    row("pr", "code"),
    row("flyer", "review"),
  ],
  snoozed: [row("later", "money")],
  updates: [{ id: "u" }],
  toRead: [{ id: "u" }],
  deprioritized: { ...nothing, open: [row("quiet-pr", "code")] },
  nowMs: NOW,
} as unknown as ForkInboxView;
const keys = (place: string) => forkInboxAt(inbox, forkInboxPlace(place)).open.map((e) => e.key);

it("files every open item in one part, except a message whose app is not known", () => {
  const parts = FORK_INBOX_FOLDERS.flatMap((folder) => [...folder.parts] as string[]);
  expect(Object.fromEntries(parts.map((part) => [part, keys(part)]))).toEqual({
    decisions: ["pick", "made-up"],
    payments: ["pay"],
    money: ["budget"],
    access: ["password", "login"],
    scheduling: ["when"],
    updates: [],
    imessage: ["text"],
    gmail: ["held-mail"],
    slack: [],
    instagram: [],
    mass: ["blast"],
    "pull-requests": ["pr"],
    content: ["flyer"],
  });
  expect(keys("drafts")).toEqual(["text", "held-mail", "blast", "whatsapp"]);
  expect(keys("reviews")).toEqual(["pr", "flyer"]);
  expect(keys("inbox")).toHaveLength(13);
  expect(keys("a-later-place")).toHaveLength(13);
});

it("narrows what is put off and deprioritized too, and keeps updates to their own place", () => {
  expect(forkInboxAt(inbox, "money").snoozed).toHaveLength(1);
  expect(forkInboxAt(inbox, "drafts").snoozed).toHaveLength(0);
  expect(forkInboxAt(inbox, "pull-requests").deprioritized.open).toHaveLength(1);
  expect(forkInboxAt(inbox, "money").updates).toHaveLength(0);
  expect(forkInboxAt(inbox, "updates").updates).toHaveLength(1);
});

it("counts what each place holds, and lists an empty part only while it is open", () => {
  const shown = (open: Parameters<typeof forkInboxFolders>[1]) =>
    forkInboxFolders(inbox, open).map(
      ({ id, count, parts }) =>
        `${id} ${count}: ${parts.map((part) => `${part.id} ${part.count}`).join(" ")}`,
    );
  expect(shown(null)).toEqual([
    "inbox 13: decisions 2 payments 1 money 1 access 2 scheduling 1 updates 1",
    "drafts 4: imessage 1 gmail 1 mass 1",
    "reviews 2: pull-requests 1 content 1",
  ]);
  expect(shown("slack")[1]).toBe("drafts 4: imessage 1 gmail 1 slack 0 mass 1");
});

it("counts under Updates what its page lists: reports too, and nothing that waits with a bot", () => {
  const at = "2027-01-11T10:00:00.000Z";
  const update = (id: string, facts: Partial<ForkInboxUpdateEntry> = {}) =>
    ({ ...row(id, "update"), id, text: id, at, ...facts }) as ForkInboxUpdateEntry;
  const view = viewForkInbox(
    {
      entries: [row("pick", "decision")],
      updates: [
        ...["a", "b", "c", "d", "e", "one too many to stand in front"].map((id) => update(id)),
        update("quiet", { lowered: true }),
        update("asked about", { talk: { waitingSince: at } } as Partial<ForkInboxUpdateEntry>),
      ],
      briefings: [{ ...row("weekly", "report"), id: "weekly", report: "Weekly", takeaway: "" }],
      more: 0,
      reach: { pending: false, unreached: [] },
    } as unknown as Parameters<typeof viewForkInbox>[0],
    new Set(),
    NOW,
  );
  const here = forkInboxAt(view, "updates");
  const listed = forkInboxPhoneRows(here, {
    arranged: { groups: [], group: "priority", fold: false },
    reports: here.briefings,
    placed: placeForkInbox(here, NOW),
    searching: false,
    unfolded: new Set(),
    // How its page opens.
    open: new Set(["quiet", "more", "reports"]),
  }).filter(({ type }) => type === "update" || type === "report");
  expect(listed).toHaveLength(8);
  expect(forkInboxPlaceCount(view, "updates")).toBe(listed.length);
});

it("gives a row the icon of the folder it is in, and of the app a message names", () => {
  expect(inbox.open.map((entry) => forkInboxFiledIn(entry))).toEqual([
    "decisions",
    "scheduling",
    "decisions",
    "payments",
    "money",
    "access",
    "access",
    "imessage",
    "gmail",
    "mass",
    "drafts",
    "pull-requests",
    "content",
  ]);
  // A heading and a card that is not in the list yet know the category alone.
  expect(forkInboxFiledIn({ category: "message" })).toBe("drafts");
});

it("groups by folder, so Access and the messages of every app are one group each", () => {
  expect(inbox.open.map((entry) => forkInboxGroupKind(entry))).toEqual([
    "decision",
    "date",
    "decision",
    "payment",
    "money",
    "access",
    "access",
    "message",
    "message",
    "message",
    "message",
    "code",
    "review",
  ]);
});

it("colors every part except news and the apps' own logos, and only folders mix kinds", () => {
  const parts = FORK_INBOX_FOLDERS.flatMap((folder) => [...folder.parts] as ForkInboxPlace[]);
  expect(parts.filter((part) => !forkInboxPlaceColor(part))).toEqual([
    "updates",
    "imessage",
    "gmail",
    "slack",
    "instagram",
  ]);
  expect(parts.some(isForkInboxMixed)).toBe(false);
  expect(FORK_INBOX_FOLDERS.every(({ id }) => isForkInboxMixed(id))).toBe(true);
});
