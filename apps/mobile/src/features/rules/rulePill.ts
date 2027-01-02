import type { LinkPillStyle } from "react-native-enriched-markdown";

import type { MarkdownLinkCustomization } from "../../native/SelectableMarkdownText.types";

/**
 * Fork: iOS draws a tag in the size of the text around it, and raised text is the one kind that has a
 * size of its own. So a rule stands in raised text, which is raised only to the middle of the line.
 */
export const FORK_SMALL_TEXT = { fontScale: 0.66, baselineOffsetScale: 0.12 };

/** How a rule stands in the text of a reply. */
export const forkPillShape = ({ forkPill }: MarkdownLinkCustomization): LinkPillStyle =>
  forkPill
    ? {
        borderColor: forkPill.edge,
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 5,
        paddingVertical: 0,
      }
    : {};

export const forkPillText = (
  { forkPill, color }: MarkdownLinkCustomization,
  fontFamily: string | undefined,
) => (forkPill ? { backgroundColor: forkPill.fill, color, fontFamily } : {});
