import { LegendList } from "@legendapp/list/react";
import { type ContextType, type ReactNode, useState } from "react";

import { ScrollArea } from "../ui/scroll-area";
import { InboxPicking } from "./InboxSelect";

const PADDING = { paddingTop: 6, paddingBottom: 12 } as const;

/** Lines drawn a screen at a time, in the scroll area the main sidebar uses. */
export function InboxLines<T extends { readonly id: string }>(props: {
  lines: readonly T[];
  selected: string | null;
  typeOf: (line: T) => string;
  /** Set where its lines can be picked. */
  picking?: ContextType<typeof InboxPicking>;
  children: (line: T) => ReactNode;
}) {
  const { typeOf, children } = props;
  const [viewport, setViewport] = useState<HTMLElement | null>(null);
  return (
    <ScrollArea
      observeContent
      scrollFade
      scrollFadePadding={false}
      viewportTabIndex={-1}
      className="[&>[data-slot=scroll-area-viewport]]:[--fade-size:0.75rem]"
    >
      <div
        ref={(node) => {
          if (node) setViewport(node.closest<HTMLElement>("[data-slot=scroll-area-viewport]"));
        }}
        className="px-2"
      >
        <LegendList<T>
          scrollElement={viewport}
          data={props.lines}
          keyExtractor={(line) => line.id}
          extraData={props.selected}
          estimatedItemSize={48}
          getItemType={typeOf}
          drawDistance={320}
          contentContainerStyle={PADDING}
          renderItem={({ item }) => (
            <InboxPicking value={props.picking ?? null}>{children(item)}</InboxPicking>
          )}
        />
      </div>
    </ScrollArea>
  );
}
