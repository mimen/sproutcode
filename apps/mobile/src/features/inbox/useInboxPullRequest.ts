import { useAtomValue } from "@effect/atom-react";
import { useFocusEffect } from "@react-navigation/native";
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
import { useEffect, useEffectEvent, useState } from "react";

import { useProjects, useThreadShell } from "../../state/entities";
import { inboxActions } from "../../state/fork-inbox-list";
import { composerPullRequests } from "../../state/pull-requests";
import { useEnvironmentQuery } from "../../state/query";
import { environmentServerConfigsAtom } from "../../state/server";
import { type PullRequestParams, pullRequestTarget } from "../pull-requests/usePullRequestDiff";

/** The pull request an entry is about, or null where nothing here can read it. */
export function useInboxPullRequest(
  entry: Pick<ForkInboxEntry, "environmentId" | "threadId">,
  item: Pick<ForkInboxQuestionItem, "questions">,
) {
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const { environmentId, threadId } = entry;
  const target = forkInboxPullRequestTarget({
    entry,
    item,
    projects: useProjects(),
    configLoaded: (id) => serverConfigs.has(id),
    projectId: useThreadShell({ environmentId, threadId })?.projectId,
  });
  const params: PullRequestParams | null = target && {
    environmentId: target.environmentId,
    ...target.reference,
    forkLands: true,
  };
  const atom = params && composerPullRequests.detail(pullRequestTarget(params));
  const query = useEnvironmentQuery(atom);
  // T3 shows a close before the host agreed to it. Only the host's word ends the entry.
  const answer = useEnvironmentQuery(atom && pullRequestHostAnswer(atom));
  const { refresh } = query;
  const readable = target !== null;
  // A bot that rewrote the item has pushed to its pull request, so it is read afresh.
  const version = item.questions[0]?.id;
  useFocusEffect(() => {
    if (readable && version) refresh();
  });
  if (!params || (!query.data && isForkInboxPullRequestUnreadable(query.failure))) return null;
  return {
    params,
    pr: query.data,
    // A stored answer paints first, and a closed one may have been reopened since.
    current: answer.successResult?.value ?? null,
    failed: !query.data && query.failure !== null,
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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a merge or close arrives with a host read, whoever made it
  useEffect(() => {
    if (state !== undefined && state !== "open") settle();
  }, [state]);
}
