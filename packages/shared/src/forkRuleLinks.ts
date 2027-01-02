import { blankMarkdownCode } from "./markdownLinks.ts";

/** Fork: rules. The link an agent writes beside what it did under a rule, `[Name](rule:r1)`. */

const HREF = /^rule:(r[1-9]\d{0,4})$/;
const LINK = /\[([^\]\n]*)\]\(<?rule:(r[1-9]\d{0,4})>?\)/g;
const ANY_LINK = /(!?)\[((?:[^[\]\n]|\[[^\]\n]*\])*)\]\(<?(https?:\/\/[^\s<>]+?)>?\)/g;
/** What can land. Any other page beside it, such as the docs, is rarely what was done. */
const LANDING =
  /^https:\/\/[^/]+\/[^/]+\/[^/]+(?:\/[^/]+)*\/(?:pull|pulls|merge_requests|commit)\/[\w-]+/i;

export const parseForkRuleHref = (href: string): string | null => HREF.exec(href)?.[1] ?? null;
/** Cheap enough for a whole message, before anything is parsed. */
export const hasForkRuleLinks = (markdown: string) => markdown.includes("](rule:r");

export interface ForkRuleMention {
  readonly ruleId: string;
  readonly name: string;
  /** The words beside it as they read once drawn, without its own, to find the place again. */
  readonly passage: string;
  /** What was done under it. Missing where the line names nothing. */
  readonly about?: { readonly url: string; readonly label: string };
}

export const isForkLanding = (url: string) => LANDING.test(url);
/** The address of the thing itself, so a link to its files or a comment is the same one. */
export const forkLandingUrl = (url: string) => LANDING.exec(url)?.[0] ?? url.replace(/[#?].*$/, "");

/** Plain words between two bits of markup: those before the link, or after it where there are few. */
function passageAt(line: string, start: number, end: number) {
  const before = /[^()[\]*_`|<>~\\]*$/.exec(line.slice(0, start))![0];
  const after = /^[^()[\]*_`|<>~\\]*/.exec(line.slice(end))![0];
  const words = (text: string) => text.replace(/^[\s.,;:-]+|\s+$/g, "");
  // The sentence that stands beside it. A long one from a word's start.
  const sentence = words(before)
    .split(/(?<=[.!?])\s+/)
    .at(-1)!;
  const first = sentence.length > 80 ? sentence.slice(-80).replace(/^\S*\s/, "") : sentence;
  return first.length >= 12 ? first : words(after).slice(0, 80).trim() || first;
}

/**
 * The rules a reply says it acted under, one for each thing done. A link in code or in a quote is no
 * use. What a use is for stands on its own line, before the next rule on it.
 */
export function forkRuleMentions(markdown: string): ReadonlyArray<ForkRuleMention> {
  if (!hasForkRuleLinks(markdown)) return [];
  const mentions: ForkRuleMention[] = [];
  const text = blankMarkdownCode(markdown);
  for (const line of text.split("\n")) {
    if (!hasForkRuleLinks(line) || /^\s*>/.test(line)) continue;
    const links = [...line.matchAll(ANY_LINK)]
      .filter(([, image]) => !image)
      .map(({ 2: label = "", 3: url = "", index }) => ({ url, label: label.trim() || url, index }));
    const landings = links.filter(({ url }) => LANDING.test(url));
    const candidates = landings.length > 0 ? landings : links.slice(0, 1);
    const rules = [...line.matchAll(LINK)];
    for (const [at, { 0: link, 1: name = "", 2: ruleId = "", index }] of rules.entries()) {
      const from = rules[at - 1]?.index ?? -1;
      // Those before it on the line, after the rule before it. Else what follows, or what the line is about.
      const own = candidates.filter((link) => link.index < index && link.index > from);
      const after = candidates.filter(
        (link) => link.index > index && link.index < (rules[at + 1]?.index ?? Infinity),
      );
      const about = own.length > 0 ? own : at === 0 && after.length > 0 ? after : [];
      const named = {
        ruleId,
        name: name.trim(),
        passage: passageAt(line, index, index + link.length) || name.trim(),
      };
      if (about.length === 0) mentions.push(named);
      for (const { url, label } of about)
        mentions.push({ ...named, about: { url: forkLandingUrl(url), label } });
    }
  }
  return mentions;
}

/** A line that is shown as plain words, and the rules it named. */
export function splitForkRules(line: string) {
  const rules = new Map<string, { readonly id: string; readonly name: string }>();
  const text = line.replace(LINK, (_link, name: string, id: string) => {
    rules.set(id, { id, name: name.trim() || id });
    return "";
  });
  return { text: text.replace(/\s+/g, " ").trim(), rules: [...rules.values()] };
}

export interface ForkFoldedRule {
  readonly ruleId: string;
  readonly name: string;
  readonly count: number;
  /** The last reply that names it. */
  readonly messageId: string;
}

/** The rules that only folded replies name, for the line they fold under. */
export function foldedForkRules(
  hidden: Iterable<{ readonly id: string; readonly text: string }>,
  shown: Iterable<{ readonly text: string }>,
): ReadonlyArray<ForkFoldedRule> {
  const found = new Map<string, { rule: ForkFoldedRule; acts: Set<string> }>();
  for (const { id, text } of hidden)
    for (const { ruleId, name, about } of forkRuleMentions(text)) {
      const acts = found.get(ruleId)?.acts ?? new Set();
      acts.add(about?.url ?? id);
      found.set(ruleId, { rule: { ruleId, name, count: acts.size, messageId: id }, acts });
    }
  if (found.size === 0) return [];
  for (const { text } of shown)
    for (const { ruleId } of forkRuleMentions(text)) found.delete(ruleId);
  return [...found.values()].map(({ rule }) => rule);
}

const MARKED = /^t3-rule:(r[1-9]\d{0,4})(#stopped)?$/;
export function parseMarkedForkRule(href: string) {
  const match = MARKED.exec(href);
  return match ? { ruleId: match[1]!, stopped: match[2] !== undefined } : null;
}

/** Around a link, it has iOS draw the rule smaller than the text it stands in. */
const SMALL = "^";
export const hasSmallForkRules = (markdown: string) =>
  markdown.includes(`${SMALL}[`) && markdown.includes("](t3-rule:r");

/**
 * For an app that can only tell a link from its address: each rule gets an address that says how it
 * stands, and one there is no rule for becomes plain text. `small` is given up where the text has that
 * sign for something else.
 */
export function markForkRuleLinks(
  markdown: string,
  look: (ruleId: string) => "active" | "stopped" | "plain",
  { stopped, small = false }: { readonly stopped: string; readonly small?: boolean },
) {
  const text = blankMarkdownCode(markdown);
  const around = small && !text.includes(SMALL) ? SMALL : "";
  let marked = "";
  let from = 0;
  for (const { 0: link, 1: name = "", 2: ruleId = "", index } of text.matchAll(LINK)) {
    const now = look(ruleId);
    marked += markdown.slice(from, index);
    marked +=
      now === "plain"
        ? name
        : now === "stopped"
          ? `${around}[${name} · ${stopped}](t3-rule:${ruleId}#stopped)${around}`
          : `${around}[${name}](t3-rule:${ruleId})${around}`;
    from = index + link.length;
  }
  return marked + markdown.slice(from);
}
