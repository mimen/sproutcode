import { blankMarkdownCode } from "@t3tools/shared/markdownLinks";

import { resolveMarkdownLinkPresentation } from "./markdownLinks";

// `name:value`, which is how a newer server writes the links only newer apps know.
const OPAQUE_LINK = /(?<![!\\])\[([^[\]\n]+)\]\(([a-z][a-z0-9+.-]*:(?!\/\/)[^\s()<>]+)\)/gi;
/** Addresses the app itself draws or opens, though no browser would. */
const OWN = /^(?:t3|model|thread|data|blob|sms)\b/i;

/**
 * Fork: a link the app can do nothing with is plain text. Drawn as a link, it would ask to be
 * pressed, and its menu would offer to open it.
 */
export function withoutUnknownLinks(markdown: string): string {
  if (!markdown.includes("](") || markdown.search(OPAQUE_LINK) < 0) return markdown;
  const text = blankMarkdownCode(markdown);
  let plain = "";
  let from = 0;
  for (const { 0: link, 1: label = "", 2: href = "", index } of text.matchAll(OPAQUE_LINK)) {
    const target = resolveMarkdownLinkPresentation(href);
    if (OWN.test(href) || target.kind !== "link" || target.href !== null) continue;
    // From the text itself, where code in the label is still there.
    plain += markdown.slice(from, index) + markdown.slice(index + 1, index + 1 + label.length);
    from = index + link.length;
  }
  return plain + markdown.slice(from);
}
