import { expect, it } from "vite-plus/test";

import {
  foldedForkRules,
  forkRuleMentions,
  markForkRuleLinks,
  parseForkRuleHref,
  parseMarkedForkRule,
} from "./forkRuleLinks.ts";

const PULL = "https://github.com/acme/lanterns/pull";
const told = (markdown: string) =>
  forkRuleMentions(markdown).map(({ ruleId, about }) => [ruleId, about?.url]);

it("reads what was done under a rule from its own line", () => {
  expect(
    told(
      [
        `Merged [#61](${PULL}/61/files#top) under [Small repairs](rule:r1). The [docs](https://lanterns.example) say why.`,
        `- Refunded L-20, [Lost parcels](rule:r2)`,
        `| [#62](${PULL}/62) and [#63](${PULL}/63) | [Small repairs](rule:r1) |`,
        `[#64](${PULL}/64) [Small repairs](rule:r1), then [the album](https://lanterns.example/a) [Albums](rule:r3)`,
      ].join("\n"),
    ),
  ).toEqual([
    ["r1", `${PULL}/61`],
    ["r2", undefined],
    ["r1", `${PULL}/62`],
    ["r1", `${PULL}/63`],
    ["r1", `${PULL}/64`],
    ["r3", undefined],
  ]);
});

it("takes no rule from code, a quote or an address that is none", () => {
  expect(
    told(
      [
        "Write `[Small repairs](rule:r1)` beside it.",
        "```",
        "[Small repairs](rule:r1)",
        "```",
        "> Merged it. [Small repairs](rule:r1)",
        "[Small repairs](rule:repairs)",
      ].join("\n"),
    ),
  ).toEqual([]);
  expect([parseForkRuleHref("rule:r12"), parseForkRuleHref("rule:r0")]).toEqual(["r12", null]);
});

it("finds the place again by the words beside the rule", () => {
  const passages = forkRuleMentions(
    [
      `- **Lamps:** merged [#61](${PULL}/61) after a check, [Small repairs](rule:r1)`,
      `Merged [#62](${PULL}/62). [Small repairs](rule:r1) The page opens again.`,
      "The map was old. I drew a new one and wrote a note. [Small repairs](rule:r1)",
      "[Albums](rule:r3)",
    ].join("\n"),
  ).map(({ passage }) => passage);
  expect(passages).toEqual([
    "after a check,",
    "The page opens again.",
    "I drew a new one and wrote a note.",
    "Albums",
  ]);
});

it("names on a fold only the rules the open replies do not", () => {
  const lamp = (n: number) => `[#${n}](${PULL}/${n}) [Small repairs](rule:r1)`;
  const hidden = [
    { id: "a", text: `${lamp(61)}\n${lamp(62)}` },
    { id: "b", text: `Again ${lamp(62)}, and put up photos. [Albums](rule:r3)` },
  ];
  expect(foldedForkRules(hidden, [{ text: "Done. [Albums](rule:r3)" }])).toEqual([
    { ruleId: "r1", name: "Small repairs", count: 2, messageId: "b" },
  ]);
  expect(foldedForkRules(hidden, [{ text: `${lamp(61)} [Albums](rule:r3)` }])).toEqual([]);
});

it("marks each rule with how it stands, and leaves a name where there is none", () => {
  const look = (id: string) =>
    id === "r1" ? ("active" as const) : id === "r2" ? ("stopped" as const) : ("plain" as const);
  const marked = markForkRuleLinks(
    "[Small repairs](rule:r1), [Lost parcels](rule:r2), [Gone](rule:r9), `[Code](rule:r1)`",
    look,
    { stopped: "Stopped" },
  );
  expect(marked).toBe(
    "[Small repairs](t3-rule:r1), [Lost parcels · Stopped](t3-rule:r2#stopped), Gone, `[Code](rule:r1)`",
  );
  const small = (text: string) => markForkRuleLinks(text, look, { stopped: "", small: true });
  expect(small("Mended `a^b`. [Small repairs](rule:r1)")).toBe(
    "Mended `a^b`. ^[Small repairs](t3-rule:r1)^",
  );
  expect(small("x^2 [Small repairs](rule:r1)")).toBe("x^2 [Small repairs](t3-rule:r1)");
  expect(parseMarkedForkRule("t3-rule:r2#stopped")).toEqual({ ruleId: "r2", stopped: true });
  expect(parseMarkedForkRule("rule:r2")).toBeNull();
});
