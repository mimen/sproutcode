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
const NOT_YET = { label: "Not yet", description: "I’ll ask what you want changed." };

interface ShipOption {
  readonly label: string;
  readonly description: string;
}

/**
 * The answers a request about a pull request offers, and which of them approve shipping it. Its
 * agent names those, since an option may as well close it. Null when it names one it does not offer.
 */
export function forkShipOptions(
  options: ReadonlyArray<ShipOption>,
  ships: ReadonlyArray<string>,
): { readonly options: ReadonlyArray<ShipOption>; readonly ships: ReadonlyArray<string> } | null {
  const given = options.filter(({ label }) => label.trim().toLowerCase() !== "not yet");
  if (given.length === 0) return { options: [SHIP_IT, NOT_YET], ships: [SHIP_IT.label] };
  if (!ships.every((ship) => given.some(({ label }) => label === ship))) return null;
  return { options: [...given, NOT_YET], ships };
}

/** Whether an answer picks an option that ships it. No other option does, and no typed words. */
export const forkShips = (
  question: { readonly forkFacts?: Pick<ForkInboxFacts, "pullRequest"> | undefined },
  answer: unknown,
): boolean => question.forkFacts?.pullRequest?.ships?.some((label) => label === answer) ?? false;

/** What its agent reads above the option the user picked. Landing and releasing it is its work. */
export const forkLandingApproval = ({ number, headSha }: ForkInboxLanding) =>
  [
    `Approved #${number}${headSha ? ` at ${headSha}` : ""}.`,
    "T3 merged nothing. Land and release it yourself, the way this repo does it, and keep at it until it is live. Rebase, fix small conflicts and rerun checks without asking. If your rules say a change needs the user, bring this request back with t3_update_request: a replacement whose pullRequest.since says what changed. If what lands differs from what they approved, link the landing as work and say why in its summary.",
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
