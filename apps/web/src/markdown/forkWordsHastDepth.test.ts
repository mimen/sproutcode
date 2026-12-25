import type { Element, ElementContent, Root } from "hast";
import { expect, it } from "vite-plus/test";

import { markdownToHast } from "./wordsHast";

function maxDepth(node: Root | ElementContent, depth = 0): number {
  if (node.type !== "root" && node.type !== "element") return depth;
  let deepest = depth;
  for (const child of (node as Root | Element).children) {
    const childDepth = maxDepth(child, depth + 1);
    if (childDepth > deepest) deepest = childDepth;
  }
  return deepest;
}

it("caps deeply nested unclosed HTML tags instead of overflowing the call stack (AA3)", async () => {
  const input = `${"<b>".repeat(4_500)}hello`;
  const hast = await markdownToHast(input, {
    math: false,
    breaks: false,
    escapeHtml: false,
    insights: false,
    extensions: {},
  });
  expect(maxDepth(hast)).toBeLessThanOrEqual(260);
});
