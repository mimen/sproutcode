import { forkInboxPlace } from "@t3tools/client-runtime/state/fork-inbox-folders";
import { createFileRoute } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { InboxPage } from "../components/inbox/InboxPage";

// fork: bots
export const Route = createFileRoute("/_chat/bots/questions")({
  /** An entry to open, by the id the list gives it. */
  validateSearch: Schema.toStandardSchemaV1(
    Schema.Struct({
      item: Schema.optional(Schema.String),
      /** What to narrow it to. An item opens in the whole Inbox, wherever it is filed. */
      place: Schema.optional(Schema.String),
    }),
  ),
  component: function Inbox() {
    const { item, place } = Route.useSearch();
    return (
      <InboxPage initial={item} place={item === undefined ? forkInboxPlace(place) : "inbox"} />
    );
  },
});
