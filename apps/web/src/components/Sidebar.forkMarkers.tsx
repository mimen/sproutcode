import type { ComponentProps, ReactNode } from "react";

import { NeedsYouHeader } from "./Sidebar.forkNeedsYou";
import type { SidebarListMarker } from "./Sidebar.logic";

/** The heading of the fork's own section. Null for a marker upstream draws. */
export const forkSectionMarker = (
  marker: SidebarListMarker,
  needsYou: ComponentProps<typeof NeedsYouHeader>["section"],
): ReactNode =>
  marker === "needs-header" ? <NeedsYouHeader key={marker} section={needsYou} /> : null;
