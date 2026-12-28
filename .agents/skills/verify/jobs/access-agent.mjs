// What the access card's walks share: its card on the page, and its agent, which keeps working on an
// answer until "next" says what to do.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export function accessAgent({ home, page, until, words, stored }) {
  const card = page.locator('form[data-v2-item-type="secret_request"]');
  const seen = async (text, seconds = 20) =>
    await until(async () => (await words()).includes(text), seconds);
  /** On the card itself: the chat holds the agent's own words for the same things. */
  const shows = async (text, seconds = 20) =>
    await until(async () => (await card.allInnerTexts()).at(-1)?.includes(text) === true, seconds);
  const press = (name) => card.last().getByRole("button", { name, exact: true }).click();
  /** What the agent does once it has the answer, and before its turn ends. */
  const next = (...calls) => {
    NodeFS.writeFileSync(
      NodePath.join(home, "next.partial"),
      calls.map((call) => JSON.stringify(call)).join("\n"),
    );
    NodeFS.renameSync(NodePath.join(home, "next.partial"), NodePath.join(home, "next"));
  };
  const change = (label, reason, look, more = {}) => [
    "request_secret",
    { requestId: "$ID", label, reason, card: look, ...more },
  ];
  const close = (settledAs) => [
    "t3_update_request",
    { requestId: "$ID", revision: "$REV", settledAs },
  ];
  const status = () =>
    stored(
      "SELECT json_extract(payload_json, '$.secretStatus') AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request' ORDER BY ordinal DESC LIMIT 1",
    );
  const cards = () =>
    stored(
      "SELECT count(*) AS found FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type = 'secret_request'",
    );
  NodeFS.writeFileSync(NodePath.join(home, "hold"), "");
  return { card, seen, shows, press, next, change, close, status, cards };
}
