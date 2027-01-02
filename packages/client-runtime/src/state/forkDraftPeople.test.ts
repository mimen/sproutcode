import { expect, it } from "vite-plus/test";

import { draftRecipient } from "./forkDraftPeople.ts";

const draft = (recipientName: string, recipientAddress: string, more: object = {}) =>
  draftRecipient({ platform: "imessage", recipientName, recipientAddress, ...more });

it("never takes a group for a person, with or without the names of its members", () => {
  const numbers = "(555) 014-2231, (555) 014-2232";
  expect(draft("Reading crew", numbers)).toEqual({
    isGroup: true,
    isPerson: false,
    line: numbers,
    short: "Reading crew",
  });
  const recipients = [
    { name: "Maya Lane", address: "(555) 014-2231" },
    { address: "(555) 014-2232" },
  ];
  expect(draft("Reading crew", numbers, { recipients }).line).toBe(
    "Maya Lane (555) 014-2231, (555) 014-2232",
  );
  expect(draft("Maya Lane, Jonas Reed", numbers).short).toBe("Maya Lane, Jonas Reed");
  expect(draft(numbers, numbers).short).toBeNull();
});

it("keeps one person, a channel and an email as they were", () => {
  expect(draft("Maya Lane", "(555) 014-2231")).toMatchObject({ isPerson: true, short: "Maya" });
  expect(draft("#front-of-house", "#front-of-house", { platform: "slack" })).toMatchObject({
    isGroup: false,
    isPerson: false,
    line: "",
    short: "#front-of-house",
  });
  expect(
    draft("Priya Nair", "priya@hall.example, Cc: sam@hall.example", { platform: "gmail" }),
  ).toMatchObject({ isGroup: false, isPerson: true });
});
