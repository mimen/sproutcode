import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

/** While whose turn it is shows, the machines with emails to send read those threads again. */
export function useInboxLastMessages(shown: boolean, open: readonly ForkInboxEntry[]) {
  const read = useAtomCommand(serverEnvironment.readCommaLastMessages, {
    label: "read who wrote last",
    // An older server doesn't know the question, and the cards then say nothing of it.
    reportFailure: false,
  });
  const machines = [
    ...new Set(open.flatMap((entry) => (entry.via === "gmail" ? [entry.environmentId] : []))),
  ]
    .sort()
    .join("\n");
  const ask = useStableCallback(() => {
    for (const environmentId of machines.split("\n") as EnvironmentId[])
      void read({ environmentId, input: {} });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the servers when the view opens, and again while it stays open
  useEffect(() => {
    if (!shown || machines === "") return;
    ask();
    const timer = setInterval(ask, 10 * 60_000);
    return () => clearInterval(timer);
  }, [shown, machines, ask]);
}
