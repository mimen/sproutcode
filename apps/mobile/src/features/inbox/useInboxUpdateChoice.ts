import type { ForkInboxUpdateEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  type ForkUpdateChoice,
  forkUpdateChoices,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import { useGT } from "gt-react-native";

import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { inboxActions } from "../../state/fork-inbox-list";

export type InboxUpdateChoice = ForkUpdateChoice;

/** What to do with an update besides asking about it. None of it answers anything. */
export function useInboxUpdateChoices(update: ForkInboxUpdateEntry) {
  const gt = useGT();
  const offered = forkUpdateChoices(update);
  const choices = [
    { id: "gotIt", icon: "checkmark", label: gt`Got it` },
    { id: "lower", icon: "arrow.down", label: gt`Lower priority` },
    { id: "less", icon: "hand.thumbsdown", label: gt`Less like this` },
    { id: "more", icon: "hand.thumbsup", label: gt`More like this` },
  ] as const satisfies readonly {
    readonly id: InboxUpdateChoice;
    readonly icon: AppSymbolName;
    readonly label: string;
  }[];
  return choices.filter(({ id }) => offered.includes(id));
}

export function chooseInboxUpdate(update: ForkInboxUpdateEntry, choice: InboxUpdateChoice) {
  if (choice === "gotIt") inboxActions.acknowledge([update], update.text);
  else if (choice === "lower") inboxActions.lower(update);
  else inboxActions.rate(update, choice);
}
