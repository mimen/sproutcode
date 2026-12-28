import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import type { ForkInboxLanding } from "@t3tools/contracts/forkInboxFacts";
import { forkInboxPullRequestUrl } from "@t3tools/contracts/forkInboxPullRequest";
import {
  PullRequestOperationError,
  type PullRequestCheckStatus,
  type PullRequestDetail,
  type PullRequestRef,
  PullRequestUnavailableError,
} from "@t3tools/contracts/pullRequest";
import * as Schema from "effect/Schema";
import { msg, part, select } from "gt-i18n";
import type { M } from "gt-i18n";

import {
  closedAgo,
  formatRelativeTimeSentence,
  openedAgo,
  type RelativeTimeSentence,
} from "../relativeTime.ts";
import { resolveChangeRequestLinkTarget } from "../changeRequestLinks.ts";
import { sourceControlClients } from "../sourceControlClients.ts";
import type { ForkInboxQuestionItem } from "./forkInboxText.ts";

export interface ForkInboxPullRequestTarget {
  /** Where it is read. Another connected machine when the agent's own has no project for it. */
  readonly environmentId: EnvironmentId;
  readonly reference: PullRequestRef;
  readonly url: string;
}

/** The pull request a request asks to ship, where this client can read it, or null. */
export function forkInboxPullRequestTarget(input: {
  readonly entry: { readonly environmentId: EnvironmentId };
  readonly item: Pick<ForkInboxQuestionItem, "questions">;
  readonly projects: ReadonlyArray<{
    readonly id: ProjectId;
    readonly environmentId: EnvironmentId;
    readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  }>;
  readonly configLoaded: (environmentId: EnvironmentId) => boolean;
  /** The agent's own project, tried first. */
  readonly projectId: ProjectId | undefined;
}): ForkInboxPullRequestTarget | null {
  const { entry, item } = input;
  const question = item.questions.length === 1 ? item.questions[0]! : null;
  return forkInboxPullRequestRefTarget({
    entry,
    pullRequest: question?.forkFacts?.pullRequest,
    projects: input.projects,
    configLoaded: input.configLoaded,
    projectId: input.projectId,
  });
}

/** Resolves a PR target directly from a `pullRequest` ref (e.g. `entry.batchPullRequest`). */
export function forkInboxPullRequestRefTarget(input: {
  readonly entry: { readonly environmentId: EnvironmentId };
  readonly pullRequest:
    | { readonly repository: string; readonly number: number; readonly host?: string | undefined }
    | undefined;
  readonly projects: ReadonlyArray<{
    readonly id: ProjectId;
    readonly environmentId: EnvironmentId;
    readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  }>;
  readonly configLoaded: (environmentId: EnvironmentId) => boolean;
  readonly projectId: ProjectId | undefined;
}): ForkInboxPullRequestTarget | null {
  const { entry, pullRequest } = input;
  const url = forkInboxPullRequestUrl(
    pullRequest ? { pullRequest } : undefined,
    sourceControlClients,
  );
  if (!url) return null;
  const target = resolveChangeRequestLinkTarget({
    url,
    projects: input.projects,
    configLoaded: input.configLoaded,
    projectId: input.projectId,
    primaryEnvironmentId: entry.environmentId,
    lendHostProject: true,
  });
  if (!target) return null;
  return {
    environmentId: target.project.environmentId,
    reference: {
      projectId: target.project.id,
      repository: target.repository,
      number: target.number,
      ...(target.host ? { host: target.host } : {}),
    },
    url,
  };
}

/** On T3's own pull request screen, opened from a request that ships it. */
export const forkInboxApproveElsewhere = (m: M) => m(msg("Its agent ships this one."));

const isUnavailable = Schema.is(PullRequestUnavailableError);
const isOperationError = Schema.is(PullRequestOperationError);

/** Nobody here can read it, as opposed to a read that failed and may work the next time. */
export const isForkInboxPullRequestUnreadable = (failure: unknown) =>
  isUnavailable(failure) || (isOperationError(failure) && failure.reason === "not-found");

export type ForkPullRequestCardState = "open" | "draft" | "merged" | "closed";

/** One thing a card says about a pull request. A host that did not tell leaves it out. */
export interface ForkPullRequestFact {
  readonly id: "checks" | "conflicts";
  readonly tone: "good" | "bad" | "wait" | "warn";
  /** Beside the others on the closed card. */
  readonly label: string;
  /** On its own row once the card is open. */
  readonly title: string;
  readonly detail?: string;
  readonly checks?: ReadonlyArray<{
    readonly name: string;
    readonly tone: CheckTone;
    readonly url: string | null;
  }>;
}

export interface ForkPullRequestCard {
  readonly state: ForkPullRequestCardState;
  readonly stateLabel: string;
  readonly author: PullRequestDetail["author"];
  /** What happened to it last, such as "Opened 3d ago". */
  readonly when: string;
  readonly facts: ReadonlyArray<ForkPullRequestFact>;
}

/** Keep every blocker in the summary. On a narrow card one positive signal is enough. */
export function forkPullRequestSummary({ facts }: ForkPullRequestCard, compact = false) {
  const attention = facts.filter((fact) => fact.tone !== "good");
  if (attention.length) return attention;
  return compact ? facts.slice(0, 1) : facts;
}

type CheckTone = "good" | "bad" | "wait" | "none";
const TONE_ORDER: ReadonlyArray<CheckTone> = ["bad", "wait", "good", "none"];
const CHECK_TONES: Record<PullRequestCheckStatus, CheckTone> = {
  success: "good",
  failure: "bad",
  cancelled: "bad",
  pending: "wait",
  "action-required": "wait",
  skipped: "none",
  neutral: "none",
};

function checksFact(
  { checks: listed }: Pick<PullRequestDetail, "checks">,
  m: M,
): ForkPullRequestFact | null {
  const checks = listed
    .filter(({ placeholder }) => !placeholder)
    .map(({ name, status, url }) => ({ name, url, tone: CHECK_TONES[status] }))
    .sort((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone));
  const count = (tone: CheckTone) => checks.filter((check) => check.tone === tone).length;
  const [failed, running, passed] = [count("bad"), count("wait"), count("good")];
  if (failed) {
    const label =
      failed === 1 ? m(msg("1 check failed")) : m(msg`${{ count: String(failed) }} checks failed`);
    return { id: "checks", tone: "bad", label, title: label, checks };
  }
  if (running)
    return {
      id: "checks",
      tone: "wait",
      label: m(msg("Checks running")),
      title: m(msg("Checks are running")),
      detail: m(msg`${{ count: String(running) }} in progress`),
      checks,
    };
  // Skipped checks alone prove nothing, so they are not shown as a pass.
  if (!passed) return null;
  return {
    id: "checks",
    tone: "good",
    label: m(msg("Checks passed")),
    title: m(msg("All checks have passed")),
    detail: m(msg`${{ count: String(passed) }} successful`),
    checks,
  };
}

const mergedAgo: RelativeTimeSentence = ({ unit, count }) =>
  msg`Merged ${select(
    { unit },
    {
      now: "just now",
      minutes: part`${{ count }}m ago`,
      hours: part`${{ count }}h ago`,
      other: part`${{ count }}d ago`,
    },
  )}`;

/** What a card shows of a pull request, in GitHub's words. */
export function forkPullRequestCard(
  pr: Pick<
    PullRequestDetail,
    | "state"
    | "author"
    | "isDraft"
    | "checks"
    | "mergeability"
    | "baseBranch"
    | "createdAt"
    | "mergedAt"
    | "closedAt"
  >,
  nowMs: number,
  m: M,
): ForkPullRequestCard {
  const state = pr.state === "open" && pr.isDraft ? "draft" : pr.state;
  const checks = checksFact(pr, m);
  const open = pr.state === "open";
  const clean = m(msg("No conflicts"));
  const conflicts = m(msg`Conflicts with ${{ branch: pr.baseBranch }}`);
  return {
    state,
    author:
      pr.author?.isBot && !pr.author.login.endsWith("[bot]")
        ? { ...pr.author, login: `${pr.author.login}[bot]` }
        : pr.author,
    stateLabel: {
      open: m(msg({ context: "pull request state" })`Open`),
      draft: m(msg({ context: "pull request state" })`Draft`),
      merged: m(msg({ context: "pull request state" })`Merged`),
      closed: m(msg({ context: "pull request state" })`Closed`),
    }[state],
    when:
      pr.state === "merged" && pr.mergedAt
        ? formatRelativeTimeSentence(pr.mergedAt, mergedAgo, m, nowMs)
        : pr.state === "closed" && pr.closedAt
          ? formatRelativeTimeSentence(pr.closedAt, closedAgo, m, nowMs)
          : formatRelativeTimeSentence(pr.createdAt, openedAgo, m, nowMs),
    facts: [
      ...(checks ? [checks] : []),
      ...(open && pr.mergeability === "mergeable"
        ? [{ id: "conflicts", tone: "good", label: clean, title: clean } as const]
        : open && pr.mergeability === "conflicting"
          ? [{ id: "conflicts", tone: "warn", label: conflicts, title: conflicts } as const]
          : []),
    ],
  };
}

export interface ForkPullRequestBadge {
  readonly state: ForkPullRequestCardState;
  readonly icon?: "alert" | "running";
  readonly label: string;
}

/** Where an approved pull request stands with its agent, or null while nobody approved it. */
export function forkPullRequestProgress(
  landing: ForkInboxLanding | undefined,
  m: M,
): ForkPullRequestBadge | null {
  if (!landing) return null;
  if (!landing.endedAs)
    return landing.broughtBack
      ? { state: "open", label: m(msg("Asked again")) }
      : { state: "open", icon: "running", label: m(msg("Shipping")) };
  if (landing.endedAs !== "merged") return { state: "closed", label: m(msg("Closed")) };
  return landing.changedFiles?.length
    ? { state: "merged", icon: "alert", label: m(msg("Merged with changes")) }
    : { state: "merged", label: m(msg({ context: "pull request state" })`Merged`) };
}
