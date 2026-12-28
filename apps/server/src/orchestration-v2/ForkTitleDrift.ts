import type { ForkTitleCheckCommand } from "@t3tools/contracts/forkTitleDrift";
import type { OrchestrationV2AppThread } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

/** The user's messages between two looks at a title. */
export const TITLE_CHECK_EVERY = 5;

/**
 * Turns the title generator into a judge of the title a thread has. Only whether the answer differs
 * is used, so a mere rewording must not count.
 */
export const TITLE_CHECK_INSTRUCTIONS = `This is a check of whether the previous title still fits, not a request for a better one.
Return the previous title exactly, character for character, when it names what the thread is about, even if it is vague, long, broad, oddly styled, in another language, or breaks the title rules above. The user may have written it.
Following up on, extending, debugging, reviewing or shipping the titled work still fits.
Return a different title only when the user's recent requests are about something the previous title does not name, so that someone looking for that work would pass this thread by.`;

type TitledThread = Pick<
  OrchestrationV2AppThread,
  "title" | "titleCheck" | "lastTitleRegeneration"
>;

/** The last check, unless the title was since changed, or regenerated and kept. */
export const currentTitleCheck = ({ title, titleCheck, lastTitleRegeneration }: TitledThread) =>
  titleCheck &&
  titleCheck.title === title &&
  !(
    lastTitleRegeneration &&
    lastTitleRegeneration.status !== "failed" &&
    DateTime.formatIso(lastTitleRegeneration.completedAt) >= titleCheck.checkedAt
  )
    ? titleCheck
    : undefined;

/** What a thread's shell says about its title: nothing while it fits. */
export const forkTitleDrift = (thread: TitledThread) => {
  const check = currentTitleCheck(thread);
  return check?.drifted ? { titleCheck: check } : {};
};

const normalized = (title: string) => title.trim().replace(/\s+/gu, " ").toLowerCase();

export const isSameTitle = (left: string, right: string) => normalized(left) === normalized(right);

/** Keeps the check with the thread. One that judged a title the thread no longer has is dropped. */
export const recordTitleCheck = Effect.fn("ForkTitleDrift.recordTitleCheck")(function* (
  command: ForkTitleCheckCommand,
  store: ProjectionStoreV2Shape,
) {
  const { thread } = yield* store.getThreadRecords(command.threadId, []);
  if (thread.title !== command.check.title || thread.deletedAt !== null) return [];
  return [
    {
      type: "thread.metadata-updated" as const,
      threadId: thread.id,
      providerInstanceId: thread.providerInstanceId,
      occurredAt: yield* DateTime.now,
      // Not activity, so the thread keeps its place in the list.
      payload: { ...thread, titleCheck: command.check },
    },
  ];
});
