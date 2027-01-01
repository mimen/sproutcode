import { expect, it } from "vite-plus/test";

import { afterRead } from "./useCommaConversation";

const message = (id: string, sentAt: number) => ({
  id,
  sentAt,
  text: id,
  sender: "Noor Haddad",
  isFromMe: false,
  attachments: [],
});

it("keeps the messages it has when they cannot be read again", () => {
  const empty = { messages: [], cursor: undefined, loading: true, failed: false, revision: 0 };
  const first = afterRead(empty, { messages: [message("noon?", 2)], nextCursor: "older" }, "timer");
  const offline = afterRead(first, null, "timer");
  expect(offline).toEqual({ ...first, failed: true });
  const again = { messages: [message("noon?", 2), message("hello?", 3)] };
  const back = afterRead(offline, again, "press");
  expect(back.messages.map(({ id }) => id)).toEqual(["hello?", "noon?"]);
  expect(back.failed).toBe(false);
});
