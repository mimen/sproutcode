import { useAtomValue } from "@effect/atom-react";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { forkInboxEntryOfVersion } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxUndoesIn } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { useGT } from "gt-react-native";
import { type ReactNode, useEffect } from "react";
import { View } from "react-native";

import { Toast } from "../../components/ui/Toast";
import { appAtomRegistry } from "../../state/atom-registry";
import { inboxAtoms, inboxNoticeAtom, inboxSession } from "../../state/fork-inbox-list";
import { useInboxNavigation } from "./useInboxNavigation";

const NOTICE_MS = 8_000;
const clear = () => appAtomRegistry.set(inboxNoticeAtom, null);

/**
 * Renders every unexpired Undo independently (so earlier Undos are never shadowed),
 * every partial batch failure with Retry, or else the last Inbox notice.
 */
export function InboxToast(props: {
  readonly bottom: number;
  /** The report that is open. A question answered in it comes back in it. */
  readonly reading?: ForkInboxBriefingEntry | undefined;
  /** Sits over it, wherever it ends. */
  readonly above?: ReactNode;
}) {
  const gt = useGT();
  const { openEntry, openReport, openThread } = useInboxNavigation();
  const session = useAtomValue(inboxSession.stateAtom);
  const notice = useAtomValue(inboxNoticeAtom);
  // An update marked less offers its own Undo, in its row (unless it is a batch summary).
  const pending = session.pending
    .filter((item) => item.kind !== "less" || item.summary !== undefined)
    .slice()
    .reverse();
  const partials = session.partialFailures;
  const shown = pending.length > 0 || partials.length > 0 ? null : notice;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a notice leaves after a while on screen, not after a while of existing
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(clear, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  const { reading } = props;
  if (pending.length === 0 && partials.length === 0 && !shown && !props.above) return null;

  const kindLabel = (kind: (typeof session.pending)[number]["kind"]) =>
    ({
      answer: gt`Answered`,
      dismiss: gt`Dismissed`,
      send: gt`Sending`,
      reply: gt`Reply sent`,
      thread: gt`Thread started`,
      more: gt`More like this`,
      less: gt`Less like this`,
      lower: gt`Lower priority`,
      done: gt({ context: "a task the user finished" })`Done`,
    })[kind];

  const thread = shown?.thread;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", left: 26, right: 26, bottom: props.bottom, gap: 8 }}
    >
      {props.above}
      {partials.map((failure) => (
        <Toast
          key={failure.id}
          message={failure.summary}
          {...(failure.error ? { description: failure.error } : {})}
          tone="danger"
          action={{
            label: gt`Retry`,
            onPress: () => void inboxSession.retryPartial(failure.id),
          }}
          dismissMode="swipe"
          onDismiss={() => inboxSession.dismissPartial(failure.id)}
        />
      ))}
      {pending.map((item) => (
        <Toast
          key={item.id}
          message={item.summary ?? (item.held ? gt`Waiting to send` : kindLabel(item.kind))}
          singleLine
          action={{
            label: gt`Undo`,
            onPress: () => {
              const here =
                reading && forkInboxUndoesIn(reading, appAtomRegistry.get(inboxSession.stateAtom));
              if (!inboxSession.undoById(item.id) || here || item.summary) return;
              const { returned } = appAtomRegistry.get(inboxSession.stateAtom);
              if (!returned) return;
              if (item.kind === "done") return openReport(returned);
              const { entries } = appAtomRegistry.get(inboxAtoms.inboxAtom);
              const entry = forkInboxEntryOfVersion(entries, returned);
              if (entry) openEntry(forkInboxEntryId(entry));
            },
          }}
        />
      ))}
      {shown ? (
        <Toast
          message={shown.title}
          {...(shown.description ? { description: shown.description } : {})}
          tone={shown.type === "error" ? "danger" : "success"}
          {...(thread
            ? {
                action: {
                  label: gt({ context: "verb, open a link" })`Open`,
                  onPress: () => {
                    clear();
                    openThread(thread);
                  },
                },
              }
            : {})}
          dismissMode="swipe"
          onDismiss={clear}
        />
      ) : null}
    </View>
  );
}
