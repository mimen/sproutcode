import { useGT } from "gt-react";
import { type CSSProperties, type ReactNode, useState } from "react";

import { RESIZABLE_WIDTH_PROPERTY, useResizableWidth } from "../../hooks/useResizableWidth";
import { observeResize } from "../../lib/observeResize";
import { RightPanelResizeHandle } from "../preview/RightPanelResizeHandle";
import { InboxLogos, InboxOneKind } from "./InboxList";

const DEFAULT_WIDTH = 420;
const MIN_WIDTH = 340;
const MAX_WIDTH = 640;
const REQUEST_MIN_WIDTH = 360;
const KEY_STEP = 16;

/** The column left of the open request, as wide as the user made it, or the whole page. */
export function InboxListPane(props: {
  resizable: boolean;
  /** Something is open over it, and it keeps its place for when that closes. */
  hidden?: boolean;
  /** Its rows are all of one kind. */
  oneKind: boolean;
  /** They have a column for logos. */
  logos: boolean;
  children: ReactNode;
}) {
  const { resizable } = props;
  const gt = useGT();
  const [maxWidth, setMaxWidth] = useState(MAX_WIDTH);
  const { width, setWidth, handlers } = useResizableWidth({
    storageKey: "t3code:inbox:list-width",
    defaultWidth: DEFAULT_WIDTH,
    minWidth: MIN_WIDTH,
    maxWidth,
    edge: "right",
  });
  return (
    <aside
      hidden={props.hidden}
      ref={(host) => {
        const row = host?.parentElement;
        if (!row || !resizable) return;
        const measure = () =>
          setMaxWidth(
            Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, row.clientWidth - REQUEST_MIN_WIDTH)),
          );
        measure();
        return observeResize(row, measure);
      }}
      className={
        resizable
          ? "relative flex min-h-0 shrink-0 flex-col border-r"
          : "flex min-h-0 min-w-0 flex-1 flex-col [&[hidden]]:hidden"
      }
      style={
        resizable
          ? ({
              [RESIZABLE_WIDTH_PROPERTY]: `${width}px`,
              width: `var(${RESIZABLE_WIDTH_PROPERTY})`,
            } as CSSProperties)
          : undefined
      }
    >
      <InboxOneKind value={props.oneKind}>
        <InboxLogos value={props.logos}>{props.children}</InboxLogos>
      </InboxOneKind>
      {resizable && (
        <RightPanelResizeHandle
          handlers={handlers}
          // Outside the list, so it never covers the scrollbar at the list's edge.
          className="left-full outline-none [-webkit-app-region:no-drag]"
          label={gt`Resize the Inbox list`}
          tabIndex={0}
          aria-valuenow={width}
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={maxWidth}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const next = {
              ArrowLeft: width - KEY_STEP,
              ArrowRight: width + KEY_STEP,
              Home: MIN_WIDTH,
              End: maxWidth,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            setWidth(next);
          }}
        />
      )}
    </aside>
  );
}
