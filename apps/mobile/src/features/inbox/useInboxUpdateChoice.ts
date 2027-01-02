import type { ForkFeedbackInput } from "@t3tools/client-runtime/state/fork-item-feedback";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import type { ForkInboxUpdateEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  type ForkUpdateChoice,
  forkUpdateChoices,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import { useGT } from "gt-react-native";

import type { AppSymbolName } from "../../components/ui/AppSymbol";
import { appAtomRegistry } from "../../state/atom-registry";
import { inboxActions, inboxRatedAtom } from "../../state/fork-inbox-list";

export type InboxUpdateChoice = Extract<ForkUpdateChoice, "gotIt" | "lower">;

/** What to do with an update besides asking about it. None of it answers anything. */
export function useInboxUpdateChoices(update: ForkInboxUpdateEntry) {
  const gt = useGT();
  const offered = forkUpdateChoices(update);
  const choices = [
    { id: "gotIt", icon: "checkmark", label: gt`Got it` },
    { id: "lower", icon: "arrow.down", label: gt`Lower priority` },
  ] as const satisfies readonly {
    readonly id: InboxUpdateChoice;
    readonly icon: AppSymbolName;
    readonly label: string;
  }[];
  return choices.filter(({ id }) => offered.includes(id));
}

export function chooseInboxUpdate(update: ForkInboxUpdateEntry, choice: InboxUpdateChoice) {
  if (choice === "gotIt") inboxActions.acknowledge([update], update.text);
  else inboxActions.lower(update);
}

/** Clears it too. `bot` is the name of the one that sent it. */
export function rateInboxUpdate(
  update: ForkInboxUpdateEntry,
  { rating, reason, scope, words }: ForkFeedbackInput,
  bot: string,
) {
  appAtomRegistry.set(inboxRatedAtom, {
    closes: forkInboxUpdateId(update),
    reason,
    bot: scope ? bot : undefined,
  });
  inboxActions.rate(update, rating, reason, scope, words);
}
