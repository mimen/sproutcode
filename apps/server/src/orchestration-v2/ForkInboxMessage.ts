/**
 * Fork: a question that carries a message to send, told from how it is asked. It belongs with the
 * drafts. Written from real requests and checked on others, so an unsure one stays a question.
 */

export interface AskedOfUser {
  readonly title: string;
  readonly question?: string | undefined;
  readonly context?: string | undefined;
  readonly options?:
    | readonly { readonly label: string; readonly description?: string | undefined }[]
    | undefined;
}

const SENDS =
  /^(?:yes, )?(?:(?:approve )?send(?:ing)?|post|email|text|reply)\b|^I['’]ll (?:send|post|reply|email|text|paste)\b|\bsends? this exact\b|\bwith this draft\b/i;
/** What the user would send the agent, or the agent the user. */
const SENDS_ELSE = /\b(?:recap|test)\b/i;
const ABOUT_SENDING =
  /^(?:send|email|text|message|dm|reply to|tell|answer|post)\b|^(?:approve|pick|review|change) (?:the |an? |your |this )?(?:\S+ ){0,4}(?:message|e-?mails?|texts?|repl(?:y|ies)|dms?|posts?)\b/i;
/** A message shown in a question is a Markdown quote. */
const QUOTED = /^\s*>/m;

const sendingOption = ({ options }: AskedOfUser) =>
  options?.find(({ label }) => SENDS.test(label) && !SENDS_ELSE.test(label));

export const carriesForkMessage = (asked: AskedOfUser) =>
  sendingOption(asked) !== undefined &&
  (ABOUT_SENDING.test(asked.title) || QUOTED.test(asked.context ?? ""));

const MASS =
  /\b(?:[1-9]\d|\d{3,}|\d{1,3},\d{3})\b (?:\S+ ){0,2}?(?:people|fans|buyers|guests|subscribers|contacts|artists|members|promoters|holders)\b|\b(?:whole|entire|full|mailing|email|text) list\b/i;
const APPS: ReadonlyArray<readonly [string, RegExp]> = [
  ["slack", /\bslack\b/i],
  ["instagram", /\b(?:[Ii]nstagram|IG)\b/],
  ["gmail", /\b(?:g?mail|e-?mail(?:s|ed|ing)?)\b/i],
  ["imessage", /\bimessage\b/i],
];
/** Elsewhere "this exact text" is the wording of any message. */
const A_TEXT = /^text\b|\b(?:this|exact|an?|one|the|unfinished) (?:\w+ )?text\b/im;

const appsNamed = (words: string) =>
  APPS.flatMap(([app, named]) => (named.test(words) ? [app] : []));

/**
 * Where its message goes out: the one app it names, or `mass` for many people at once. The words
 * that ask count before those that explain. Undefined when they name none, or more than one.
 */
export function forkMessageApp(asked: AskedOfUser): string | undefined {
  const asks = `${asked.title}\n${asked.question ?? ""}`;
  if (MASS.test(asks)) return "mass";
  const option = sendingOption(asked);
  const explains = (asked.context ?? "")
    .split("\n")
    .filter((line) => !QUOTED.test(line))
    .join("\n");
  const named = appsNamed(asks);
  if (named.length === 0 && A_TEXT.test(asks)) return "imessage";
  for (const apps of [
    named,
    appsNamed(`${option?.label ?? ""}\n${option?.description ?? ""}`),
    appsNamed(explains),
  ])
    if (apps.length) return apps.length === 1 ? apps[0] : undefined;
  return undefined;
}
