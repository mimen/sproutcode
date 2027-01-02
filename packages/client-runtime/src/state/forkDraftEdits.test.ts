import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it } from "vite-plus/test";

import {
  createForkDraftEdits,
  type ForkDraftEdits,
  type ForkDraftSource,
  type ForkStoredDraftEdit,
  readForkDraftEdit,
} from "./forkDraftEdits.ts";

const draft = (change: Partial<ForkDraftSource> = {}): ForkDraftSource => ({
  environmentId: "here",
  threadId: "thread" as never,
  turnItemId: "first",
  text: "We start at 7.",
  subject: undefined,
  to: undefined,
  cc: undefined,
  ...change,
});

/** One device, whose app can start again with what it kept. */
function device() {
  let kept: ForkDraftEdits = new Map();
  const start = () =>
    createForkDraftEdits({
      registry: AtomRegistry.make(),
      write: (_key, _edit, all) => {
        kept = all;
      },
    });
  return { start, kept: () => kept };
}

it("keeps an edit over a restart, and never over what was typed since", () => {
  const phone = device();
  phone.start().edit(draft(), { text: "We start at 7:15." });
  const left = phone.kept();

  const quick = phone.start();
  quick.edit(draft(), { text: "We start at 8." });
  quick.restore(left);
  expect(quick.read(draft()).text).toBe("We start at 8.");

  // Taken back before the device had read its file, it stays taken back.
  const undone = phone.start();
  undone.edit(draft(), { text: "x" });
  undone.drop(draft());
  undone.restore(left);
  expect(undone.read(draft())).toMatchObject({ text: "We start at 7.", isEdited: false });

  const slow = phone.start();
  slow.restore(left);
  expect(slow.read(draft())).toMatchObject({ text: "We start at 7:15.", isEdited: true });
});

it("keeps the user's text through a rewrite, and says that it is behind", () => {
  const { edit, read, drop } = device().start();
  edit(draft(), { text: "We start at 7:15." });
  const anew = draft({ turnItemId: "second", replaces: ["first"], text: "Doors at 6:30." });
  expect(read(anew)).toMatchObject({ text: "We start at 7:15.", isBehind: true });
  drop(anew);
  expect(read(anew)).toMatchObject({ text: "Doors at 6:30.", isEdited: false, isBehind: false });
});

it("lets go of an edit once it went out, and gives a failed one back", () => {
  const { edit, read, settle, giveBack } = device().start();
  edit(draft(), { text: "We start at 7:15." });
  const send = (type: "send" | "snooze") =>
    ({
      ...draft(),
      type: "draft",
      action: { type, text: "We start at 7:15." },
      written: { text: "We start at 7." },
    }) as never;
  settle(send("snooze"));
  expect(read(draft()).isEdited).toBe(true);
  settle(send("send"));
  expect(read(draft()).isEdited).toBe(false);
  giveBack(send("send"));
  expect(read(draft()).text).toBe("We start at 7:15.");
});

it("reads only what it can have written itself, and not for ever", () => {
  const edit: ForkStoredDraftEdit = { fields: { text: "a" }, of: { text: "b" }, at: 1_000 };
  expect(readForkDraftEdit(edit, 2_000)).toBe(edit);
  expect(readForkDraftEdit(edit, 1_000 + 31 * 24 * 60 * 60_000)).toBeNull();
  for (const wrong of [null, "x", {}, { fields: {} }]) {
    expect(readForkDraftEdit(wrong, 2_000)).toBeNull();
  }
});
