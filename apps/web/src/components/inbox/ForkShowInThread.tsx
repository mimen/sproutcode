import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react";
import { useEffect } from "react";
import { create } from "zustand";

import { ThreadLinkPicker } from "../ThreadLinkPicker";
import { Dialog, DialogDescription, DialogHeader, DialogPopup, DialogTitle } from "../ui/dialog";
import { useInboxActions } from "./useInboxActions";

const usePicking = create<{ readonly entry: ForkInboxEntry | null }>(() => ({ entry: null }));

/** Asks which thread shows the entry as well. */
export const pickForkShowingThread = (entry: ForkInboxEntry) => usePicking.setState({ entry });

/** The thread picker behind "Bring into a thread". It goes to the thread that was picked. */
export function ForkShowInThread() {
  const gt = useGT();
  const actions = useInboxActions();
  const entry = usePicking((state) => state.entry);
  const close = () => usePicking.setState({ entry: null });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- leaving the Inbox takes its dialog along, or it would be open on the way back
  useEffect(() => () => usePicking.setState({ entry: null }), []);
  if (!entry) return null;
  const { environmentId } = entry;
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogPopup className="max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{gt`Bring into a thread`}</DialogTitle>
          <DialogDescription dir="auto">{entry.title}</DialogDescription>
        </DialogHeader>
        <ThreadLinkPicker
          environmentId={environmentId}
          pending={false}
          forkWithout={entry.threadId}
          isLinked={() => false}
          onSelect={(threadId) => {
            close();
            void actions
              .showIn(entry, { environmentId, threadId })
              .then((isShown) => isShown && actions.openThread({ environmentId, threadId }));
          }}
        />
      </DialogPopup>
    </Dialog>
  );
}
