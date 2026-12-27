import { useAtomValue } from "@effect/atom-react";
import type {
  ForkInboxSettleEntry,
  ForkInboxSettleItem,
} from "@t3tools/client-runtime/state/fork-inbox-actions";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxPullRequestTarget,
  isForkInboxPullRequestUnreadable,
} from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { pullRequestHostAnswer } from "@t3tools/client-runtime/state/pull-requests";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, useEffectEvent, useMemo, useState } from "react";

import { useIsFocused } from "../../lib/screenState.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { pullRequests } from "../../state/forge.ts";
import { inboxActions } from "../../state/forkInboxList.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { environmentProjects, environmentThreadShells } from "../../state/threads.ts";
import { type PullRequestParams, pullRequestTarget } from "../pull-requests/pullRequestDiff.ts";

const NO_DETAIL = Atom.make(AsyncResult.initial<PullRequestDetail, never>(false));

/** The pull request an entry is about, or null where nothing here can read it. */
export function useInboxPullRequest(
  entry: Pick<ForkInboxEntry, "environmentId" | "threadId">,
  item: Pick<ForkInboxQuestionItem, "questions">,
) {
  const { environmentId, threadId } = entry;
  const serverConfigs = useAtomValue(environmentPresentations.serverConfigsAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const projectId = useAtomValue(
    environmentThreadShells.threadShellAtom({ environmentId, threadId }),
    (thread) => thread?.projectId,
  );
  const target = useMemo(
    () =>
      forkInboxPullRequestTarget({
        entry: { environmentId },
        item,
        projects,
        configLoaded: (id) => serverConfigs.has(id),
        projectId,
      }),
    [environmentId, item, projects, serverConfigs, projectId],
  );
  const params = useMemo<PullRequestParams | null>(
    () =>
      target && {
        environmentId: target.environmentId,
        ...target.reference,
        title: `#${target.reference.number}`,
        forkLands: true,
      },
    [target],
  );
  const atom = useMemo(
    () => (params ? pullRequests.detail(pullRequestTarget(params)) : NO_DETAIL),
    [params],
  );
  const result = useAtomValue(atom);
  // T3 shows a close before the host agreed to it. Only the host's word ends the entry.
  const answer = useAtomValue(pullRequestHostAnswer(atom));
  const focused = useIsFocused();
  const version = item.questions[0]?.id;
  useEffect(() => {
    if (focused && atom !== NO_DETAIL) appAtomRegistry.refresh(atom);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a bot that rewrote the item has pushed to its pull request, so it is read afresh
  }, [focused, atom, version]);
  const pr = AsyncResult.getOrElse(result, () => null);
  const failure = result._tag === "Failure" && pr === null ? Cause.squash(result.cause) : null;
  if (!params || isForkInboxPullRequestUnreadable(failure)) return null;
  return {
    params,
    pr,
    // A stored answer paints first, and a closed one may have been reopened since.
    current: answer._tag === "Success" && !answer.waiting ? answer.value : null,
    failed: failure !== null,
  };
}
export type InboxPullRequest = NonNullable<ReturnType<typeof useInboxPullRequest>>;

/** Closes the entry once its pull request ends, on this page or anywhere else. */
export function useSettleInboxPullRequest(props: {
  readonly entry: ForkInboxSettleEntry;
  readonly item: ForkInboxSettleItem;
  readonly pullRequest: InboxPullRequest | null;
  readonly onClosed: (() => void) | undefined;
}) {
  const { entry, item, pullRequest } = props;
  const current = pullRequest?.current ?? null;
  const [watched, setWatched] = useState(false);
  if (current?.state === "open" && !watched) setWatched(true);
  const state = current?.state;
  const settle = useEffectEvent(() => {
    if (!current) return;
    void inboxActions
      .settlePullRequest(entry, item, current, watched)
      .then((over) => over && watched && props.onClosed?.());
  });
  useEffect(() => {
    if (state !== undefined && state !== "open") settle();
  }, [state]);
}
