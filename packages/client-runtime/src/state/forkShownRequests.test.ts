import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkShownRequest } from "@t3tools/contracts/forkInbox";
import { expect, it } from "vite-plus/test";

import type { ForkInboxEntry } from "./forkInboxList.ts";
import { forkShownEntries } from "./forkShownRequests.ts";

const here = { environmentId: EnvironmentId.make("mac"), threadId: ThreadId.make("here") };
const entry = (more: object) =>
  ({ environmentId: "mac", threadId: "owner", type: "question", title: "Hall", ...more }) as never;
const ref = (requestId: string, more: object = {}) =>
  ({ threadId: "owner", requestId, at: "2026-01-01T00:00:00Z", ...more }) as never;

it("finds a shown request again after its agent wrote it anew, and never on another machine", () => {
  const found = (refs: ForkShownRequest[], entries: ForkInboxEntry[]) =>
    forkShownEntries(here, refs, entries).map((one) => one && [one.key, one.answeredIn]);
  expect(
    found(
      [ref("asked"), ref("comma-draft:one"), ref("bot-old", { itemId: "renewal" }), ref("gone")],
      [
        entry({ key: "bot-new", itemId: "renewal" }),
        entry({ key: "comma-draft:two", type: "draft", talk: { id: "comma-draft:one" } }),
        entry({ key: "asked" }),
        entry({ key: "gone", environmentId: "mini" }),
        entry({ key: "gone", threadId: "other" }),
      ],
    ),
  ).toEqual([["asked", "here"], ["comma-draft:two", "here"], ["bot-new", "here"], null]);
});
