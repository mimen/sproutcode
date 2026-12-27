import { TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxPullRequestRef } from "@t3tools/contracts/forkInboxFacts";
import { forkInboxPullRequestUrl } from "@t3tools/contracts/forkInboxPullRequest";
import type { OrchestrationV2Command } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import * as ProjectService from "../project/ProjectService.ts";
import * as PullRequestService from "../pullRequest/PullRequestService.ts";
import { sourceControlDefinitions } from "../sourceControl/sourceControlDefinitions.ts";
import { approvedPullRequest, LandingHeadChecked } from "./ForkInboxLanding.ts";
import { readPrints } from "./ForkInboxPrint.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

type ProjectShell = Effect.Success<
  ReturnType<ProjectService.ProjectService["Service"]["listShells"]>
>[number];

/** The project here that can read a pull request, or undefined where only another machine can. */
export function pullRequestReference(url: string, known: ReadonlyArray<ProjectShell>) {
  const link = sourceControlDefinitions.parseChangeRequestUrl(url)?.link;
  if (!link) return undefined;
  const reads = (
    test: "isChangeRequestInRepository" | "canReadChangeRequestOnHost",
    { repositoryIdentity: identity }: ProjectShell,
  ) =>
    identity?.provider !== undefined &&
    sourceControlDefinitions.get(identity.provider)[test](identity, link);
  const project =
    known.find((candidate) => reads("isChangeRequestInRepository", candidate)) ??
    known.find((candidate) => reads("canReadChangeRequestOnHost", candidate));
  return (
    project && {
      projectId: project.id,
      host: link.authority ?? link.host,
      repository: link.repository,
      number: link.number,
    }
  );
}

/** The version the user approves, as the host has it now, and a print of its changes. */
const checkLandingHead = Effect.fn("ForkInboxLanding.checkHead")(function* (
  pullRequest: ForkInboxPullRequestRef,
) {
  const projects = yield* ProjectService.ProjectService;
  const pullRequests = yield* PullRequestService.PullRequestService;
  const { number } = pullRequest;
  const unreadable = "Could not check the pull request, so nothing was approved. Try again.";
  const known = yield* projects.listShells().pipe(Effect.mapError(() => unreadable));
  const url = forkInboxPullRequestUrl({ pullRequest }, sourceControlDefinitions);
  const reference = url && pullRequestReference(url, known);
  if (!reference) return {};
  // Not the summary: GitHub's leaves the head out. The held detail may be older than the push.
  yield* pullRequests.invalidate({ reference });
  const { state, headSha } = yield* pullRequests
    .detail({ ...reference, allowStale: false })
    .pipe(Effect.mapError(() => unreadable));
  if (state !== "open")
    return yield* Effect.fail(`#${number} is already ${state}, so nothing was approved.`);
  if (headSha === undefined) return yield* Effect.fail(unreadable);
  // Without prints it still lands. The history then says only that it did.
  const prints = yield* readPrints(pullRequests, reference).pipe(
    Effect.orElseSucceed(() => undefined),
  );
  return { headSha: headSha.toLowerCase(), ...(prints ? { prints } : {}) };
});

/** Lets a command through. An approval goes on only once the host was asked about its pull request. */
export const checksLanding =
  (command: OrchestrationV2Command) =>
  <A, E, R>(dispatch: Effect.Effect<A, E, R>) => {
    const { commandId, type: commandType } = command;
    const check = Effect.gen(function* () {
      if (
        command.type !== "runtime-request.respond" ||
        !command.requestId.startsWith("fork:inbox:")
      )
        return null;
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const { threadId, requestId } = command;
      const { item } = yield* threads.getTurnItem({
        threadId,
        itemId: TurnItemId.make(`item:${requestId}`),
      });
      const approved = approvedPullRequest(command, item);
      if (!approved) return null;
      // A repeat of an approval the server took gets the same reply, whatever happened since.
      return (yield* threads.hasReceipt(commandId)) ? {} : yield* checkLandingHead(approved);
    }).pipe(
      Effect.mapError(
        (cause) => new Orchestrator.OrchestratorDispatchError({ commandId, commandType, cause }),
      ),
    );
    return dispatch.pipe(Effect.provideServiceEffect(LandingHeadChecked, check));
  };

/** The same dispatch, with an approval to land checked on its way in. */
export const landingChecked =
  <Rest extends ReadonlyArray<unknown>, A, E, R>(
    dispatch: (command: OrchestrationV2Command, ...rest: Rest) => Effect.Effect<A, E, R>,
  ) =>
  (command: OrchestrationV2Command, ...rest: Rest) =>
    dispatch(command, ...rest).pipe(checksLanding(command));
