import { use, useEffect, useState } from "react";
import type { LayoutChangeEvent } from "react-native";

import { InboxRoom } from "./InboxPageFrame";
import { inboxStageRoom } from "./inboxStageHeight";

/** Text and the reply box get their last height within this. */
const SETTLE_MS = 100;

/**
 * The room for the large piece, measured once for the page and kept: it must not change while the
 * answers fold or the keyboard moves. Until then the viewer is laid out and not shown. `shows` names
 * what else is in the viewer, and with something else there it is measured again.
 */
export function useInboxStage(staysClear: boolean, shows = "") {
  const room = use(InboxRoom);
  const [viewer, setViewer] = useState<{ above: number; height: number } | null>(null);
  const [drawn, setDrawn] = useState<number | null>(null);
  const [stage, setStage] = useState<{ left: number; shows: string } | null>(null);
  const isMeasuring = staysClear && stage?.shows !== shows;
  const fits =
    isMeasuring && room !== null && viewer !== null && drawn !== null
      ? inboxStageRoom({ room, above: viewer.above, rest: viewer.height - drawn })
      : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- native layout arrives in several steps, and only the last one counts
  useEffect(() => {
    if (fits === null) return;
    const timer = setTimeout(() => setStage({ left: fits, shows }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [fits, shows]);
  return {
    /** Null where nothing was measured. */
    left: stage?.left ?? null,
    isHidden: staysClear && stage === null,
    onViewer: ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
      setViewer((known) =>
        known?.above === layout.y && known.height === layout.height
          ? known
          : { above: layout.y, height: layout.height },
      ),
    onStage: ({ nativeEvent: { layout } }: LayoutChangeEvent) => setDrawn(layout.height),
  };
}
