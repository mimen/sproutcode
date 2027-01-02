import { expect, it } from "vite-plus/test";

import { withoutUnknownLinks } from "./forkPlainLinks";
import { nativeMarkdown } from "./nativeMarkdownStream";

it("draws a link of a kind this app does not know as plain text", () => {
  const merged = "Merged [#61](https://github.com/acme/lanterns/pull/61)";
  const drawn = nativeMarkdown(`${merged} [Small \`repairs\`](shelf:r1), then [two](shelf:r2).`, {
    fileLink: undefined,
    math: false,
  });
  expect(drawn.markdown).toBe(`${merged} Small \`repairs\`, then two.`);
});

it("leaves every link alone that the app opens or draws, and code", () => {
  const text = [
    "[mail](mailto:a@b.example) [call](tel:+15550100) [site](https://a.example) [go](#part) [doc](docs/a.md)",
    "[line](src/app.ts:12) [Ann](t3-thread://v1/thread_a) [quote](t3-citation:v1:abc) [Opus](model:claude/opus)",
    "![dot](data:image/png;base64,AAAA) ![pic](shelf:r1) `[code](shelf:r1)` [editor](vscode://file/a)",
    "```\n[code](shelf:r1)\n```",
  ].join("\n");
  expect(withoutUnknownLinks(text)).toBe(text);
});
