import type { ForkTask, ForkTaskAction } from "@t3tools/contracts/forkTasks";

import { forkPaymentLink } from "./forkPaymentMarks.ts";

/**
 * Fork: what the card of a payment does, the same on every client. Paying and asking the payee are
 * its own buttons. Everything else about it is an answer to its bot.
 */

type Task = Pick<ForkTask, "payment" | "outcomes" | "links" | "state">;

/** What a button of the card sends. Nothing typed goes along. */
const done = (outcome: string | undefined): ForkTaskAction => ({
  type: "done",
  ...(outcome === undefined ? {} : { outcome }),
});

/** The outcomes the card has buttons for: that it is paid, and that its bot asks the payee first. */
const actionsOf = ({ outcomes = [] }: Pick<Task, "outcomes">) => ({
  paid: outcomes[0],
  asks: outcomes.find((outcome, index) => index > 0 && outcome.confirms === true),
});

/** The outcomes left to answer with. */
export function forkPaymentAnswers(task: Pick<Task, "outcomes">) {
  const { paid, asks } = actionsOf(task);
  return (task.outcomes ?? []).filter((outcome) => outcome !== paid && outcome !== asks);
}

/** Null where they were paid this way before. A word this app does not know counts as the careful one. */
export const forkPaymentCare = ({
  payeeDetails,
}: Pick<NonNullable<Task["payment"]>, "payeeDetails">) =>
  payeeDetails === "known" ? null : payeeDetails === "new" ? "new" : "changed";

export function readForkPayment(task: Task) {
  if (!task.payment) return null;
  const { paid, asks } = actionsOf(task);
  const [address] = task.links ?? [];
  const opens = address ? (forkPaymentLink(address.url) ?? ("unsafe" as const)) : null;
  const care = forkPaymentCare(task.payment);
  return {
    care,
    /** The app names its button, with the amount, whatever the bot calls the outcome. */
    paid: done(paid?.label),
    asks: asks ? { label: asks.label, action: done(asks.label) } : null,
    /** The button to press next. None while something is missing or its link is not safe. */
    leads:
      task.state === "preparing" || opens === "unsafe"
        ? null
        : care === "changed"
          ? asks
            ? ("asks" as const)
            : null
          : ("paid" as const),
    /** Where to pay. Its name is the real address, never what the bot calls it. */
    opens,
    address: address?.url,
  };
}
export type ForkPaymentCard = NonNullable<ReturnType<typeof readForkPayment>>;
