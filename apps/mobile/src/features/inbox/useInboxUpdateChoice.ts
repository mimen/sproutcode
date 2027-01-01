import type { ForkInboxUpdateEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react-native";

import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { inboxActions } from "../../state/fork-inbox-list";

export type InboxUpdateChoice = "gotIt" | "lower" | "less" | "more";

/** The four things to do with an update besides asking about it. None of them answers anything. */
export function useInboxUpdateChoices() {
  const gt = useGT();
  return [
    { id: "gotIt", icon: "checkmark", label: gt`Got it` },
    { id: "lower", icon: "arrow.down", label: gt`Lower priority` },
    { id: "less", icon: "hand.thumbsdown", label: gt`Less like this` },
    { id: "more", icon: "hand.thumbsup", label: gt`More like this` },
  ] as const satisfies readonly {
    readonly id: InboxUpdateChoice;
    readonly icon: AppSymbolName;
    readonly label: string;
  }[];
}

export function chooseInboxUpdate(update: ForkInboxUpdateEntry, choice: InboxUpdateChoice) {
  if (choice === "gotIt") inboxActions.acknowledge([update], update.text);
  else if (choice === "lower") inboxActions.lower(update);
  else inboxActions.rate(update, choice);
}
