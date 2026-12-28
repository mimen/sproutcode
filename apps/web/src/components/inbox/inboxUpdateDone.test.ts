import { expect, it } from "vite-plus/test";

import { standingInboxDone } from "./inboxUpdateDone";

const done = {
  choice: "lower" as const,
  text: "Lower priority",
  closes: ["update"],
  undo: async () => true,
};
const session = (closes: readonly (readonly string[])[], errors: readonly string[] = []) => ({
  pending: closes.map((ids, index) => ({
    id: String(index),
    closes: ids,
    kind: "lower" as const,
    label: "",
  })),
  errors: new Map(errors.map((id) => [id, "This bot was archived."])),
});

it("offers to undo the last choice until something newer is done or it comes back", () => {
  expect(standingInboxDone(done, session([["update"]]))).toBe(done);
  // Sent, it can still be taken back.
  expect(standingInboxDone(done, session([]))).toBe(done);
  expect(standingInboxDone(done, session([["update"], ["answer"]]))).toBeNull();
  expect(standingInboxDone(done, session([], ["update"]))).toBeNull();
});
