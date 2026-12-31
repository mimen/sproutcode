import { useAtomValue } from "@effect/atom-react";
import {
  forkTaskEndedLabel,
  forkTaskErrorLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import { useGT, useMessages } from "gt-react-native";
import { useEffect } from "react";
import { View } from "react-native";

import { Toast } from "../../components/ui/Toast";
import { appAtomRegistry } from "../../state/atom-registry";
import { forkTaskNoticeAtom, undoForkTask } from "../../state/fork-tasks";

const NOTICE_MS = 8_000;
const clear = () => appAtomRegistry.set(forkTaskNoticeAtom, null);

/** What was just done with a task and its Undo, or why an Undo did not go through. */
export function ForkTaskToast({ bottom }: { readonly bottom: number }) {
  const gt = useGT();
  const m = useMessages();
  const notice = useAtomValue(forkTaskNoticeAtom);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a notice leaves after a while on screen, not after a while of existing
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(clear, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  if (!notice) return null;
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 26, right: 26, bottom }}>
      {notice.type === "ended" ? (
        <Toast
          message={forkTaskEndedLabel(notice.task.state, m)}
          singleLine
          action={{
            label: gt`Undo`,
            onPress: () => {
              // Once is enough, and a second would be refused.
              clear();
              void undoForkTask(notice.task);
            },
          }}
        />
      ) : (
        <Toast
          message={forkTaskErrorLabel(notice.reason, m)}
          tone="danger"
          dismissMode="swipe"
          onDismiss={clear}
        />
      )}
    </View>
  );
}
