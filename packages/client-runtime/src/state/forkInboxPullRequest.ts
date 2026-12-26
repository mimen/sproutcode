import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxLand } from "@t3tools/contracts/forkInboxFacts";
import { forkInboxPullRequest } from "@t3tools/contracts/forkInboxPullRequest";
import {
  PullRequestOperationError,
  type PullRequestRef,
  PullRequestUnavailableError,
} from "@t3tools/contracts/pullRequest";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { resolveChangeRequestLinkTarget } from "../changeRequestLinks.ts";
import { sourceControlClients } from "../sourceControlClients.ts";
import type { ForkInboxActions } from "./forkInboxActions.ts";
import type { ForkInboxEntry } from "./forkInboxList.ts";
import type { ForkInboxQuestionItem } from "./forkInboxText.ts";
import type { ThreadStructure } from "./models.ts";
import { derivePendingThreadRequests, type ThreadPendingUserInput } from "./threadRequests.ts";

export interface ForkInboxPullRequestTarget {
  /** Where it is read. Another connected machine when the bot's own has no project for it. */
  readonly environmentId: EnvironmentId;
  readonly reference: PullRequestRef;
  readonly url: string;
  /** Its bot named it, rather than only linking to it. */
  readonly named: boolean;
  /** Its bot lands it, so the user approves a version of it here and nothing here merges it. */
  readonly landing?: Omit<ForkInboxLand, "headSha">;
}

/** The pull request a request is about, where this client can read it, or null for the plain card. */
export function forkInboxPullRequestTarget(input: {
  readonly entry: { readonly environmentId: EnvironmentId; readonly category: string };
  readonly item: Pick<ForkInboxQuestionItem, "questions">;
  readonly projects: ReadonlyArray<{
    readonly id: ProjectId;
    readonly environmentId: EnvironmentId;
    readonly repositoryIdentity?: RepositoryIdentity | null | undefined;
  }>;
  readonly configLoaded: (environmentId: EnvironmentId) => boolean;
  /** The bot's own project, tried first. */
  readonly projectId: ProjectId | undefined;
}): ForkInboxPullRequestTarget | null {
  const { entry, item } = input;
  const question = item.questions.length === 1 ? item.questions[0]! : null;
  if (!question?.forkRevision) return null;
  const found = forkInboxPullRequest(question, entry.category, sourceControlClients);
  const named = question.forkFacts?.pullRequest;
  const target =
    found &&
    resolveChangeRequestLinkTarget({
      url: found.url,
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
    ...found,
    ...(named?.botLands
      ? {
          landing: {
            repository: named.repository,
            number: named.number,
            ...(named.host ? { host: named.host } : {}),
            revision: question.forkRevision,
          },
        }
      : {}),
  };
}

/** A thread can have a PR request even when its owner has no bot Inbox entry. */
export type ThreadPullRequestProps = {
  readonly thread: Pick<ForkInboxEntry, "environmentId" | "threadId">;
  readonly request: Pick<ForkInboxQuestionItem, "requestId" | "questions"> & {
    readonly createdAt: string;
  };
  readonly disabled: boolean;
};

/** The thread's request in the shape that closes an Inbox entry once its pull request ends. */
export const threadPullRequestEntry = ({ thread, request }: ThreadPullRequestProps) => ({
  entry: {
    environmentId: thread.environmentId,
    threadId: thread.threadId,
    key: request.requestId,
    title: request.questions[0]!.question,
    createdAt: request.createdAt,
  },
  item: {
    requestId: request.requestId,
    questions: request.questions,
    status: "waiting" as const,
  },
});

export function threadLandingApproval(
  { thread, request, disabled }: ThreadPullRequestProps,
  target: ForkInboxPullRequestTarget,
  actions: Pick<ForkInboxActions, "approveLanding">,
) {
  const { landing } = target;
  if (disabled || !landing) return null;
  return (headSha: string) =>
    actions.approveLanding({ ...thread, title: request.questions[0]!.question }, request, {
      ...landing,
      headSha,
    });
}

const HEAD = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * What Approve to land says and whether it can be pressed. Checks do not hold it back: the landing
 * command runs its own, and the user sees them beside the button.
 */
export function forkInboxLandingControl(
  pr: {
    readonly state: string;
    readonly isDraft: boolean;
    readonly mergeability: string;
    readonly headSha?: string | undefined;
    readonly baseBranch: string;
    readonly number: number;
  },
  m: M,
) {
  const headSha = pr.headSha?.toLowerCase();
  const number = String(pr.number);
  const blocked =
    pr.state !== "open"
      ? m(msg("This pull request is no longer open."))
      : pr.isDraft
        ? m(msg("It is still a draft."))
        : pr.mergeability === "conflicting"
          ? m(msg("It has conflicts, so it cannot land yet."))
          : headSha && HEAD.test(headSha)
            ? null
            : m(msg("T3 cannot tell which version this is. Refresh and try again."));
  return {
    label: m(msg("Approve to land")),
    confirm: m(msg("Confirm approval?")),
    busy: m(msg("Approving...")),
    title: m(msg`Approve #${{ number }} to land?`),
    /** What the press does, and does not do. */
    detail: m(
      msg`T3 does not merge it. The bot lands this exact version (${{ sha: headSha?.slice(0, 7) ?? "" }}) into ${{ branch: pr.baseBranch }}.`,
    ),
    blocked,
    headSha: blocked === null ? headSha : undefined,
  };
}

export type ThreadPullRequestLanding =
  | {
      readonly kind: "open";
      readonly request: ThreadPendingUserInput;
      readonly landing: Omit<ForkInboxLand, "headSha">;
    }
  | {
      readonly kind: "approved";
      readonly repository: string;
      readonly number: number;
      readonly host?: string | undefined;
    };

const EMPTY_THREAD_LANDINGS: ReadonlyArray<ThreadPullRequestLanding> = Object.freeze([]);

const normalizePullRequestHost = (host: string | undefined) => (host ?? "github.com").toLowerCase();

const samePullRequestTarget = (
  left: {
    readonly repository: string;
    readonly number: number;
    readonly host?: string | undefined;
  },
  right: {
    readonly repository: string;
    readonly number: number;
    readonly host?: string | undefined;
  },
) =>
  left.number === right.number &&
  left.repository.toLowerCase() === right.repository.toLowerCase() &&
  normalizePullRequestHost(left.host) === normalizePullRequestHost(right.host);

/**
 * Pull requests this thread asks a bot to land, either still open or approved and waiting to land.
 * Module-level selector for `useThreadStructureValue`.
 */
export function selectThreadPullRequestLandings(
  structure: Pick<ThreadStructure, "runtimeRequests" | "turnItems"> | null,
): ReadonlyArray<ThreadPullRequestLanding> {
  if (structure === null) return EMPTY_THREAD_LANDINGS;
  const landings: ThreadPullRequestLanding[] = [];
  for (const request of derivePendingThreadRequests(structure).userInputs) {
    const question = request.questions.length === 1 ? request.questions[0] : null;
    const named = question?.forkFacts?.pullRequest;
    if (!question?.forkRevision || !named?.botLands) continue;
    landings.push({
      kind: "open",
      request,
      landing: {
        repository: named.repository,
        number: named.number,
        ...(named.host ? { host: named.host } : {}),
        revision: question.forkRevision,
      },
    });
  }
  for (const item of structure.turnItems) {
    if (item.type !== "user_input_request" || !item.forkLanding || item.forkLanding.endedAs) {
      continue;
    }
    const named = item.questions.length === 1 ? item.questions[0]?.forkFacts?.pullRequest : null;
    if (!named?.botLands) continue;
    landings.push({
      kind: "approved",
      repository: named.repository,
      number: named.number,
      ...(named.host ? { host: named.host } : {}),
    });
  }
  return landings.length === 0 ? EMPTY_THREAD_LANDINGS : landings;
}

/** Matches a PR opened beside a thread against its bot-landed requests; open wins over approved. */
export function findThreadPullRequestLanding(
  landings: ReadonlyArray<ThreadPullRequestLanding>,
  reference: {
    readonly repository: string;
    readonly number: number;
    readonly host?: string | undefined;
  },
): ThreadPullRequestLanding | null {
  const open = landings.findLast(
    (entry) => entry.kind === "open" && samePullRequestTarget(entry.landing, reference),
  );
  if (open) return open;
  return (
    landings.findLast(
      (entry) => entry.kind === "approved" && samePullRequestTarget(entry, reference),
    ) ?? null
  );
}

/** On T3's own pull request screen, opened from a card whose bot lands it. */
export const forkInboxLandingElsewhere = (m: M) =>
  m(msg("The bot lands this one. Approve it from its card."));

/** The link to a pull request its bot only named, for the plain card where T3 cannot read it. */
export function forkInboxPullRequestLink(item: ForkInboxQuestionItem): string {
  const question = item.questions.length === 1 ? item.questions[0]! : null;
  const named = question?.forkFacts?.pullRequest;
  const found = named && forkInboxPullRequest(question!, "code", sourceControlClients);
  return found && !question!.forkContext?.includes(found.url)
    ? `\n\n[${named.repository}#${named.number}](${found.url})`
    : "";
}

const isUnavailable = Schema.is(PullRequestUnavailableError);
const isOperationError = Schema.is(PullRequestOperationError);

/** Nobody here can read it, as opposed to a read that failed and may work the next time. */
export const isForkInboxPullRequestUnreadable = (failure: unknown) =>
  isUnavailable(failure) || (isOperationError(failure) && failure.reason === "not-found");
