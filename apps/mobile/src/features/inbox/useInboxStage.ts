import { use, useEffect, useState } from "react";
import type { LayoutChangeEvent } from "react-native";

import { InboxRoom } from "./InboxPageFrame";
import { INBOX_STAGE, inboxStageHeight } from "./inboxStageHeight";

/** Text and the reply box get their last height within this. */
const SETTLE_MS = 100;

/**
 * The height of the large piece, measured once for the page and kept: it must not change while the
 * answers fold or the keyboard moves. Until then the viewer is laid out and not shown.
 */
export function useInboxStage(staysClear: boolean) {
  const room = use(InboxRoom);
  const [viewer, setViewer] = useState<{ above: number; height: number } | null>(null);
  const [drawn, setDrawn] = useState<number | null>(null);
  const [stage, setStage] = useState<number | null>(null);
  const isMeasuring = staysClear && stage === null;
  const fits =
    isMeasuring && room !== null && viewer !== null && drawn !== null
      ? inboxStageHeight({ room, above: viewer.above, rest: viewer.height - drawn })
      : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- native layout arrives in several steps, and only the last one counts
  useEffect(() => {
    if (fits === null) return;
    const timer = setTimeout(() => setStage(fits), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [fits]);
  return {
    stage: stage ?? INBOX_STAGE,
    isMeasuring,
    onViewer: ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
      setViewer((known) =>
        known?.above === layout.y && known.height === layout.height
          ? known
          : { above: layout.y, height: layout.height },
      ),
    onStage: ({ nativeEvent: { layout } }: LayoutChangeEvent) => setDrawn(layout.height),
  };
}
