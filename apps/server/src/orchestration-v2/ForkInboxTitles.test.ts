import { expect, it } from "@effect/vitest";
import type { ForkBotItem } from "@t3tools/contracts/forkBots";

import {
  inboxCategory,
  inboxDraftTitle,
  inboxItemKind,
  inboxItemTitle,
  inboxQuestionTitle,
} from "./ForkInboxTitles.ts";

const asked = (header: string, question: string, forkTask = false) =>
  inboxQuestionTitle({ header, question, forkTask });
const reported = (summary: string, question: string) =>
  inboxItemTitle({ id: "AR-1", kind: "decide", summary, question } as ForkBotItem);

// Every bot's queue is older than the title field, so these rules are what the whole list reads like.
it("says what to do from a header, question or summary written without a title", () => {
  expect([
    asked("Load-in · Pier", "How do you want to handle the pier load-in?"),
    asked("HL-14 · Dentist", "How should the dentist's office be told?"),
    asked("Blood draw", "It was never booked. How should the agent reschedule it?"),
    asked("Rivera offer", "Ana Rivera wrote twice this week. What now?"),
    asked("Portal", "Clear the portal sign-in", true),
    asked("Tent sync", "Check (Recommended)", true),
    reported("#2368 sync drops late tickets; 37 missing. Land it? Default: hold", "Land #2368?"),
    reported("Sam still has the old role: revoke it?", "Sam still has the old role. Revoke it?"),
    reported("Ana offered Friday. Reply?", "Ana offered Friday. How do you want to reply?"),
    reported("Tent quote is in", "Should I accept the tent quote?"),
    reported("Menu fix", "Land acme/festival.example#42 so menus open on touch?"),
  ]).toEqual([
    "Decide how to handle the pier load-in",
    "Decide on Dentist",
    "Decide how to reschedule Blood draw",
    "Decide on Rivera offer",
    "Clear the portal sign-in",
    "Check Tent sync",
    "Land #2368: sync drops late tickets; 37 missing",
    "Revoke it: Sam still has the old role",
    "Decide how to reply: Ana offered Friday",
    "Accept the tent quote",
    "Land #42 so menus open on touch",
  ]);
});

it("never cuts a title inside a bracket, and lets the request's own shape decide its kind", () => {
  const long = reported(
    "Vendors",
    "Send the vendor packet to every supplier who replied (Pier Nine Audio, Dock Street Tents, Harbor Ice and five more)?",
  );
  expect(long).toBe("Send the vendor packet to every supplier who replied");
  expect(inboxCategory({ title: "Land #2368", task: true, category: "date" })).toBe("task");
  // With screenshots on it a bot calls it content, and it still is a pull request.
  for (const category of ["content", "choice", "money", "scheduling"])
    expect(
      inboxCategory({ title: "Merge the payroll reminder", pullRequest: { number: 42 }, category }),
    ).toBe("code");
});

it("tells two drafts to one person apart by their title, or by how they start", () => {
  const draft = {
    platform: "sms",
    recipientName: "Ana Rivera",
    recipientAddress: "",
    subject: null,
  };
  expect(inboxDraftTitle({ ...draft, title: "Tell Ana who to find Friday", text: "Hi" })).toBe(
    "Tell Ana who to find Friday",
  );
  expect(
    inboxDraftTitle({ ...draft, text: "Hey Ana! The van can load at 3.\nAsk for Jonah." }),
  ).toBe("Text Ana Rivera: The van can load at 3. Ask for Jonah.");
  expect(inboxDraftTitle({ ...draft, text: null })).toBe("Text Ana Rivera");
});

const kind = (
  title: string,
  labels: readonly string[],
  more: { category?: string; context?: string; question?: string } = {},
) => {
  const { category, sendsBy } = inboxItemKind(
    {
      id: "AR-1",
      kind: "decide",
      summary: title,
      options: labels.map((label) => ({ label, description: "." })),
      ...more,
    } as ForkBotItem,
    title,
  );
  return sendsBy ? `${category} ${sendsBy}` : category;
};

it("trusts the kinds bots use now, and not the word they once had for everything", () => {
  const yes = ["Yes", "No"];
  expect([
    kind("Pay Hilltop Carts the deposit", yes, { category: "payment" }),
    kind("Approve Owen's extra hours", yes, { category: "money" }),
    // Never `access`: that is a credential, which its own thread alone shows.
    kind("Change the forum password", yes, { category: "access" }),
    kind("Approve the poster", yes, { category: "content" }),
    kind("Accept the walkthrough on Tuesday", yes, { category: "scheduling" }),
    // A message comes out of it, and it still is about the time.
    kind("Tell Noor which times work", ["Send it", "Wait"], { category: "date" }),
    kind("Replace the leaked token poster", yes, { category: "choice" }),
    kind("Replace the leaked token", yes, { category: "decision" }),
    kind("Pick a gift under $30", yes, { category: "decision" }),
    kind("Decide when to open doors", yes),
    kind("Pick a new announce date", yes, { category: "decision" }),
    kind("Look at the poster", yes, { category: "review" }),
  ]).toEqual([
    "payment",
    "money",
    "security",
    "review",
    "date",
    "date",
    "decision",
    "security",
    "decision",
    "date",
    "date",
    "review",
  ]);
});

it("files a question that carries a message as one, under the app it names", () => {
  const quote = "> The vans go to the east entrance.";
  const send = ["Send it (Recommended)", "Don't send it"];
  expect([
    kind("Email Maya about the vans", send, { category: "choice" }),
    kind("Tell Maya where to park", send, { question: "Send Maya this Slack message?" }),
    kind("Take the chairs", ["Send this exact text", "Pass"], { context: quote }),
    kind("Text Maya the gate code", send),
    kind("Tell fans that tickets open", send, { question: "Email these 320 people?" }),
    kind("Reply to Maya", send, { context: `Maya asked on Instagram.\n\n${quote} Email me.` }),
    // It names two apps, so nothing says which.
    kind("Reply to Maya", send, { question: "Send it on Slack or by email?" }),
    kind("Send a recap of the call", ["Send a quick recap", "Skip it"]),
    kind("Sort out the chairs", ["I didn't send it", "It was extra"], { context: quote }),
  ]).toEqual([
    "message gmail",
    "message slack",
    "message",
    "message imessage",
    "message mass",
    "message instagram",
    "message",
    "decision",
    "decision",
  ]);
});

it("reads a payment from before bots could say so by its title, and never one after", () => {
  const written = (title: string, since: string | undefined, category = "money") =>
    inboxItemKind(
      { id: "P", kind: "decide", summary: title, category, since } as ForkBotItem,
      title,
    ).category;
  const before = "2027-01-02T12:00:00.000Z";
  expect(
    ["Pay the hall deposit", "Refund Noor", "Raise the budget"].map((t) => written(t, before)),
  ).toEqual(["payment", "payment", "money"]);
  expect(written("Pay the hall deposit", undefined)).toBe("payment");
  expect(written("Pay the hall deposit", "2027-02-01T12:00:00.000Z")).toBe("money");
  expect(written("Pay the hall deposit", before, "choice")).toBe("decision");
});
