import type { ForkInboxJob } from "@t3tools/client-runtime/state/fork-inbox-actions";
import {
  createForkInboxSession,
  type ForkInboxHolding,
} from "@t3tools/client-runtime/state/fork-inbox-session";
import { create } from "zustand";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { saveInboxUnsent } from "./inboxUnsent";

/** What sending needs of the rest of the app, which reads this session itself. */
type Delivery = Pick<
  ForkInboxHolding<ForkInboxJob>,
  "reachable" | "replay" | "stillOpen" | "sends"
>;
let delivery: Delivery | null = null;
export const connectInboxSession = (next: Delivery) => {
  delivery = next;
};

/**
 * What this window did and the server has not confirmed. It is stored as it is made, so a reload, a
 * quit or a lost connection delays it and never loses it.
 */
export const inboxSession = createForkInboxSession<ForkInboxJob>({
  registry: appAtomRegistry,
  holding: {
    save: async (submissions) => saveInboxUnsent(submissions),
    keepsRefused: true,
    unclearAttempts: 2,
    retryMs: 3_000,
    reachable: (job) => delivery?.reachable(job) ?? true,
    replay: (job, submission, sendBy) =>
      delivery?.replay(job, submission, sendBy) ??
      Promise.resolve({ type: "unreached", error: null }),
    sends: {
      explain: (job, label, why) => delivery?.sends.explain(job, label, why) ?? "",
      giveBack: (job) => delivery?.sends.giveBack(job),
    },
    stillOpen: (closes) => delivery?.stillOpen(closes) ?? true,
  },
});

/** What the user typed as a task's outcome, by request, until it goes out. */
export const useInboxOutcomes = create<Record<string, string>>(() => ({}));
