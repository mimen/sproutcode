import type { ForkInboxFacts, ForkInboxLanding } from "./forkInboxFacts.ts";

/** Fork: the pull request an Inbox request is about, and how one ends the request it is about. */

/** The part of the source control registry this needs. Both the server and the clients have one. */
interface ChangeRequestUrls {
  readonly parseChangeRequestUrl: (url: string) => {
    readonly link: { readonly host: string; readonly repository: string; readonly number: number };
  } | null;
  readonly findByPublicHost: (host: string) =>
    | {
        readonly changeRequestUrl: (input: {
          readonly host: string;
          readonly repository: string;
          readonly number: number;
        }) => string | null;
      }
    | undefined;
}

/** Only the one its agent named. A link in the text is a link, whatever the title says. */
export function forkInboxPullRequestUrl(
  facts: Pick<ForkInboxFacts, "pullRequest"> | undefined,
  urls: ChangeRequestUrls,
): string | null {
  const named = facts?.pullRequest;
  if (!named) return null;
  const { repository, number } = named;
  const host = (named.host ?? "github.com").toLowerCase();
  const url =
    urls.findByPublicHost(host)?.changeRequestUrl({ host, repository, number }) ??
    `https://${host}/${repository}/pull/${number}`;
  return urls.parseChangeRequestUrl(url) ? url : null;
}

export interface ForkPullRequestState {
  readonly state: string;
  readonly number: number;
  readonly headSha?: string | undefined;
  readonly mergedAt?: string | null | undefined;
  readonly closedAt?: string | null | undefined;
}

/** Whether the pull request leaves nothing to answer. */
export const forkPullRequestEnds = ({ state }: Pick<ForkPullRequestState, "state">) =>
  state === "merged" || state === "closed";

/** The answer a request closes with once its pull request ended. Its bot reads it. */
export const forkPullRequestEnding = ({ state, number, headSha }: ForkPullRequestState) =>
  state === "merged"
    ? `Merged #${number}${headSha ? ` at ${headSha.slice(0, 7)}` : ""}. It is done, so do not merge it or ask about it again. Carry on with what waited on it.`
    : `Closed #${number} without merging. Do not merge it or ask about it again.`;

const SHIP_IT = { label: "Ship it", description: "I’ll merge it and release it." };
/** Ships too, once the agent made the changes written beside it. */
export const FORK_SHIP_WITH_CHANGES = "Ship with changes";
/** Ships nothing. What they ask for comes back to them first. */
export const FORK_REQUEST_CHANGES = "Request changes";
const SHIP_WITH = {
  label: FORK_SHIP_WITH_CHANGES,
  description: "I fix it and ship without asking again.",
};
const ASK_FOR = {
  label: FORK_REQUEST_CHANGES,
  description: "I fix it and show you first.",
};
/** The answers that say little without words. */
export const FORK_SHIP_WORDS: readonly string[] = [FORK_SHIP_WITH_CHANGES, FORK_REQUEST_CHANGES];
const OWN = new Set(["not yet", ...FORK_SHIP_WORDS.map((label) => label.toLowerCase())]);

interface ShipOption {
  readonly label: string;
  readonly description: string;
}

/**
 * The answers a request about a pull request offers, and which of them approve shipping it as it is.
 * Its agent names those, since an option may as well close it. T3 adds the ones that change it. Null when it names one it does not offer.
 */
export function forkShipOptions(
  options: ReadonlyArray<ShipOption>,
  ships: ReadonlyArray<string>,
): { readonly options: ReadonlyArray<ShipOption>; readonly ships: ReadonlyArray<string> } | null {
  const given = options.filter(({ label }) => !OWN.has(label.trim().toLowerCase()));
  if (given.length === 0) return { options: [SHIP_IT, SHIP_WITH, ASK_FOR], ships: [SHIP_IT.label] };
  if (!ships.every((ship) => given.some(({ label }) => label === ship))) return null;
  return { options: [...given, ...(ships.length ? [SHIP_WITH] : []), ASK_FOR], ships };
}

/**
 * Whether an answer picks an option that ships it, and whether the user wants something changed
 * first. Words alone pick nothing, and "Ship with changes" approves nothing without any.
 */
export function forkShips(
  question: {
    readonly options: readonly { readonly label: string }[];
    readonly forkFacts?: Pick<ForkInboxFacts, "pullRequest"> | undefined;
  },
  answer: unknown,
  hasFiles = false,
): { readonly withChanges: boolean } | null {
  const ships = question.forkFacts?.pullRequest?.ships ?? [];
  if (typeof answer !== "string") return null;
  const [pick, ...words] = answer.split("\n\n");
  const withChanges = hasFiles || words.join("").trim() !== "";
  if (ships.some((label) => label === pick)) return { withChanges };
  return withChanges &&
    pick === FORK_SHIP_WITH_CHANGES &&
    question.options.some(({ label }) => label === pick)
    ? { withChanges }
    : null;
}

/** What its agent reads above the option the user picked. Landing and releasing it is its work. */
export const forkLandingApproval = ({ number, headSha }: ForkInboxLanding, withChanges = false) =>
  [
    `Approved #${number}${headSha ? ` at ${headSha}` : ""}.`,
    "T3 merged nothing. Land and release it yourself, the way this repo does it, and keep at it until it is live. Rebase, fix small conflicts and rerun checks without asking. If your rules say a change needs the user, bring this request back with t3_update_request: a replacement whose pullRequest.since says what changed. If what lands differs from what they approved, link the landing as work and say why in its summary.",
    ...(withChanges
      ? [
          "Where their words ask for a change, make exactly that first and nothing else, check it, then ship without asking again. That is no reason to bring it back. Bring it back only if you can't do it as they wrote it, or it changes more than they can expect from their words.",
        ]
      : []),
    "Their choice:",
  ].join("\n");

/** How an approval stands, for a history that shows one word for it. */
export const forkLandingOutcome = ({ endedAs, changedFiles, broughtBack }: ForkInboxLanding) =>
  endedAs === "merged" && changedFiles?.length
    ? "landed_changed"
    : (endedAs ?? (broughtBack ? "brought_back" : "approved"));

const ENDING =
  /^(Merged|Closed) #(\d+)(?: at [0-9a-f]{7}\. It is done, so|\. It is done, so| without merging\.) do not merge it or ask about it again\./i;

export function readForkPullRequestEnding(answer: string | null | undefined) {
  const [, state, number] = ENDING.exec(answer ?? "") ?? [];
  return state
    ? {
        state: state.toLowerCase() === "merged" ? ("merged" as const) : ("closed" as const),
        number: Number(number),
      }
    : null;
}
