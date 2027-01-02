import { useRef, useState } from "react";

import type { ForkTaskFailure } from "../../state/fork-tasks";

/**
 * What ends a task from its page. The page leaves only once the server has it. A failure stays on the
 * page, or goes to `onMissed` where the user has left it by then.
 */
export function useForkTaskFinish(page: {
  readonly isFocused: () => boolean;
  readonly onDone: () => void;
  readonly onMissed: (failure: ForkTaskFailure) => void;
}) {
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ForkTaskFailure | null>(null);
  /** A second press can come before the button is drawn as off. */
  const isBusy = useRef(false);
  const finish = async (send: () => Promise<ForkTaskFailure | "nothing" | null>) => {
    if (isBusy.current) return;
    isBusy.current = true;
    setSending(true);
    setFailure(null);
    const result = await send();
    // The page is on its way out, where nothing more is to be sent.
    if (result === null && page.isFocused()) return page.onDone();
    isBusy.current = false;
    setSending(false);
    if (result === null || result === "nothing") return;
    setFailure(result);
    if (!page.isFocused()) page.onMissed(result);
  };
  return { sending, failure, finish };
}
