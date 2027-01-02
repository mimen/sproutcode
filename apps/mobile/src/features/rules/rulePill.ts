import type { LinkPillStyle } from "react-native-enriched-markdown";

import type { MarkdownLinkCustomization } from "../../native/SelectableMarkdownText.types";

/** Fork: how a rule stands in the text of a reply. Its letters are as large as the text's own. */
export const forkPillShape = ({ forkPill }: MarkdownLinkCustomization): LinkPillStyle =>
  forkPill
    ? {
        borderColor: forkPill.edge,
        borderWidth: 1,
        borderRadius: 999,
        paddingHorizontal: 6,
        paddingVertical: 0,
      }
    : {};

export const forkPillText = (
  { forkPill, color }: MarkdownLinkCustomization,
  fontFamily: string | undefined,
) => (forkPill ? { backgroundColor: forkPill.fill, color, fontFamily } : {});
