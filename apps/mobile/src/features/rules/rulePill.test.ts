import { hasSmallForkRules, markForkRuleLinks } from "@t3tools/shared/forkRuleLinks";
import { expect, it } from "vite-plus/test";

import { nativeMarkdown } from "../../lib/nativeMarkdownStream";
import {
  type EnrichedMarkdownAstNode,
  parseEnrichedMarkdown,
} from "../../lib/parseEnrichedMarkdown.test-support";

const drawn = ({ type, content, attributes, children = [] }: EnrichedMarkdownAstNode): string =>
  type === "Text"
    ? (content ?? "")
    : type === "Link" || type === "Superscript"
      ? `<${type} ${attributes?.url ?? ""}>${children.map(drawn).join("")}</>`
      : children.map(drawn).join("");

it("the phone's text library draws a rule in the small text, and nothing else", async () => {
  const text = markForkRuleLinks(
    "I mended it.[Small repairs](rule:r1), see [the page](https://lanterns.example).",
    () => "active",
    { stopped: "Stopped", small: true },
  );
  const { markdown } = nativeMarkdown(text, { fileLink: undefined, math: false });
  const tree = await parseEnrichedMarkdown(markdown, { superscript: hasSmallForkRules(markdown) });
  expect(drawn(tree)).toBe(
    "I mended it.<Superscript ><Link t3-rule:r1>Small repairs</></>, see <Link https://lanterns.example>the page</>.",
  );
});
