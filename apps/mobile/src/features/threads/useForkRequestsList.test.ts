import { expect, it } from "vite-plus/test";

import { listInThread } from "./useForkRequestsList";

it("leaves no list behind when a notification leads to another thread", () => {
  const open = { threadKey: "hall", isOpen: true, picked: null };
  expect(listInThread(open, "hall")).toBe(open);
  const elsewhere = listInThread(open, "printer");
  expect(elsewhere).toBeNull();
  // And it is not up again on the way back.
  expect(listInThread(elsewhere, "hall")).toBeNull();
});
