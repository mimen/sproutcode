import { ForkRuleId } from "@t3tools/contracts/forkRules";
import * as Schema from "effect/Schema";
import { parse as parseToml } from "smol-toml";

/** Fork: rules. The file they stand in, in the bots folder. A folder, so it never lists as a bot. */
export const FORK_RULES_PATH = "_fleet/rules.toml";

export interface ForkRule {
  readonly id: ForkRuleId;
  readonly name: string;
  /** What the user agreed to, in the words that hold. */
  readonly words: string;
  readonly limits: readonly string[];
  /** Ids of the bots it is for, or null where it is for every agent. */
  readonly bots: readonly string[] | null;
  readonly state: string;
  readonly since?: string;
  readonly answer?: string;
  /** Since when it holds again. Only one after a stop takes the stop back. */
  readonly started?: string;
  readonly ended?: string;
}
export interface ForkRulesFile {
  readonly rules: readonly ForkRule[];
  /** The bot that keeps the file. */
  readonly keeper?: string;
  /** What could not be read, for the log. */
  readonly problems: readonly string[];
}
export const NO_FORK_RULES: ForkRulesFile = { rules: [], problems: [] };

const isRuleId = Schema.is(ForkRuleId);
const text = (value: unknown) => {
  // TOML has dates of its own.
  const plain = value instanceof Date ? value.toISOString() : value;
  return typeof plain === "string" && plain.trim() ? plain.trim() : undefined;
};
const texts = (value: unknown) =>
  (Array.isArray(value) ? value : []).flatMap((each: unknown) => text(each) ?? []);

/** A rule that is incomplete is left out, so nobody acts on half of one. */
export function parseForkRules(contents: string): ForkRulesFile {
  let file: Record<string, unknown>;
  try {
    file = parseToml(contents);
  } catch (cause) {
    return { rules: [], problems: [`not TOML: ${String(cause).split("\n")[0]}`] };
  }
  const rules = new Map<string, ForkRule>();
  const problems: string[] = [];
  for (const [at, entry] of (Array.isArray(file.rule) ? file.rule : []).entries()) {
    const fields = (typeof entry === "object" && entry !== null ? entry : {}) as Record<
      string,
      unknown
    >;
    const id = text(fields.id);
    const [name, words] = [text(fields.name), text(fields.words)];
    const bots = fields.for === "everyone" ? null : texts(fields.for);
    const problem = !isRuleId(id)
      ? "no id like r1"
      : rules.has(id)
        ? "its id is taken"
        : !name || !words
          ? "no name or words"
          : bots?.length === 0
            ? "nobody it is for"
            : undefined;
    if (problem || !isRuleId(id) || !name || !words) {
      problems.push(`${id ?? `rule ${at + 1}`}: ${problem}`);
      continue;
    }
    const [since, answer, started, ended] = [
      text(fields.since),
      text(fields.answer),
      text(fields.started),
      text(fields.ended),
    ];
    rules.set(id, {
      id,
      name,
      words,
      limits: texts(fields.limits),
      bots,
      state: text(fields.state) ?? "active",
      ...(since ? { since } : {}),
      ...(answer ? { answer } : {}),
      ...(started ? { started } : {}),
      ...(ended ? { ended } : {}),
    });
  }
  const keeper = text(file.keeper);
  return { rules: [...rules.values()], ...(keeper ? { keeper } : {}), problems };
}

/** A rule as it holds on this machine. */
export interface ForkRuleNow extends ForkRule {
  readonly endedAt?: string;
}
export interface ForkRulesNow extends ForkRulesFile {
  readonly rules: readonly ForkRuleNow[];
}
/** With what the user stopped here since. */
export function withForkRuleStops(
  rules: readonly ForkRule[],
  stops: ReadonlyMap<string, string>,
): ForkRuleNow[] {
  return rules.map((rule) => {
    if (rule.state !== "active") return rule.ended ? { ...rule, endedAt: rule.ended } : rule;
    const stoppedAt = stops.get(rule.id);
    return !stoppedAt || Date.parse(rule.started ?? "") > Date.parse(stoppedAt)
      ? rule
      : { ...rule, state: "stopped", endedAt: stoppedAt };
  });
}

/**
 * What an ordinary thread is told beside its message while a rule for everyone is stopped and still in
 * the file. Its agent has read that rule in the instructions, where a stop does not reach.
 */
export function forkStoppedText(rules: readonly ForkRuleNow[]): string | undefined {
  const stopped = rules.filter(({ bots, state }) => bots === null && state === "stopped");
  return stopped.length
    ? `The user stopped ${stopped.map(({ id, name }) => `the rule ${name} (${id})`).join(" and ")}. Don't act under it, whatever your instructions say. Ask first.`
    : undefined;
}

/** What a bot reads of its own rules. Its brief can go on naming one that no longer holds. */
export function forkRulesText(rules: readonly ForkRuleNow[], botId: string): string | undefined {
  const own = rules.filter(({ bots }) => bots?.includes(botId));
  const holds = own.filter(({ state }) => state === "active");
  const over = rules.filter(
    (rule) => rule.state !== "active" && (rule.state === "stopped" || own.includes(rule)),
  );
  const named = over
    .filter(({ bots }) => bots === null || bots.includes(botId))
    .map(({ id, name }) => `${name} (${id})`);
  const parts = [
    ...(holds.length
      ? [
          "Rules the user agreed to, each with its id. Within one you act without asking:",
          ...holds.map(({ id, name, words, limits }) =>
            [`- ${name} (${id}): ${words}`, ...limits.map((limit) => `  - ${limit}`)].join("\n"),
          ),
        ]
      : []),
    ...(named.length
      ? [`No longer in force, so ask before you act as they say: ${named.join(", ")}.`]
      : []),
  ];
  return parts.length ? parts.join("\n") : undefined;
}
