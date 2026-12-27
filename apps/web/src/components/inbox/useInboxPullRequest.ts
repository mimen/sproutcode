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
import type { ForkPullRequestState } from "@t3tools/contracts/forkInboxPullRequest";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useProjects, useServerConfigs, useThreadShell } from "../../state/entities";
import { inboxThreadRef } from "../../state/forkInbox";
import { pullRequestEnvironment } from "../../state/pullRequests";
import { useEnvironmentQuery } from "../../state/query";
import { useInboxActions } from "./useInboxActions";

export type InboxPullRequest = NonNullable<ReturnType<typeof useInboxPullRequest>>;

/** The pull request an entry is about, or null where nothing here can read it. */
export function useInboxPullRequest(
  entry: Pick<ForkInboxEntry, "environmentId" | "threadId">,
  item: Pick<ForkInboxQuestionItem, "questions">,
) {
  const serverConfigs = useServerConfigs();
  const target = forkInboxPullRequestTarget({
    entry,
    item,
    projects: useProjects(),
    configLoaded: (environmentId) => serverConfigs.has(environmentId),
    projectId: useThreadShell(inboxThreadRef(entry))?.projectId,
  });
  // The panel's own read, under the same key, without the close it shows before the host agreed.
  const query = useEnvironmentQuery(
    target &&
      pullRequestHostAnswer(
        pullRequestEnvironment.detail({
          environmentId: target.environmentId,
          input: { ...target.reference, allowStale: false },
        }),
      ),
  );
  const version = item.questions[0]?.id;
  const read = useRef(version);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a bot that rewrote the item has pushed to its pull request, so the host is asked again
  useEffect(() => {
    if (read.current === version) return;
    read.current = version;
    query.refresh();
  }, [version, query]);
  if (!target || (!query.data && isForkInboxPullRequestUnreadable(query.failure))) return null;
  return {
    target,
    // A stored answer paints first, and a closed one may have been reopened since.
    failed: !!query.failure,
    refresh: query.refresh,
    current: query.isSuccess && !query.isPending ? query.data : null,
  };
}

/** Closes the entry once its pull request ends, on this page or anywhere else. */
export function useSettleInboxPullRequest(props: {
  entry: ForkInboxSettleEntry;
  item: ForkInboxSettleItem;
  pullRequest: InboxPullRequest | null;
  onClosed: (() => void) | undefined;
}) {
  const { entry, item } = props;
  const actions = useInboxActions();
  const current = props.pullRequest?.current ?? null;
  const [watched, setWatched] = useState(false);
  if (current?.state === "open" && !watched) setWatched(true);
  const settle = (pullRequest: ForkPullRequestState) => {
    void actions
      .settlePullRequest(entry, item, pullRequest, watched)
      .then((over) => over && watched && props.onClosed?.());
  };
  const state = current?.state;
  const settleCurrent = useEffectEvent(() => current && settle(current));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a merge or close made elsewhere arrives with a host read, not a click
  useEffect(() => {
    if (state !== undefined && state !== "open") settleCurrent();
  }, [state]);
}
