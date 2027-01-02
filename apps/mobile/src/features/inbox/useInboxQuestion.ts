import { useAtomValue } from "@effect/atom-react";
import { choiceWithWords, sendsChoice } from "@t3tools/client-runtime/state/fork-answering";
import { forkShipRepeats } from "@t3tools/client-runtime/state/fork-item";
import { forkTaskAnswer } from "@t3tools/client-runtime/state/fork-bots";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { staysWithBot } from "@t3tools/contracts/forkInbox";
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import type { ProviderUserInputAnswers } from "@t3tools/contracts/providerPolicy";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react-native";

import * as Dialog from "../../components/ui/Dialog";
import { useProject, useThreadShell } from "../../state/entities";
import { uploadedFiles } from "../../state/fork-answer-files";
import { inboxActions } from "../../state/fork-inbox-list";
import { useEnvironmentScope } from "../../state/session";
import { sendFromReplyBox } from "../../state/fork-reply-box";
import { useInboxExchange } from "./InboxTalk";
import { inboxOutcomesAtom, useInboxAnswer } from "./useInboxAnswer";

export function useWorkspaceRoot(ref: ScopedThreadRef) {
  const thread = useThreadShell(ref);
  const project = useProject(
    thread ? { environmentId: ref.environmentId, projectId: thread.projectId } : null,
  );
  return { thread, workspaceRoot: thread?.worktreePath ?? project?.workspaceRoot ?? null };
}

/**
 * What answers an open question, wherever its card is: on its own page, in a report, and in the
 * reply box of either. The draft lives in the app's stores, so all of them hold the same one.
 */
export function useInboxQuestion(input: {
  readonly entry: ForkInboxEntry;
  readonly item: ForkInboxQuestionItem;
  readonly detail: ForkInboxItemResult;
  /** False while the list already has another version of it. */
  readonly current?: boolean;
  /** It left the list by the user's hand. */
  readonly onClosed: () => void;
  /** The user wrote about it, which leaves it open. */
  readonly onSaid?: (() => void) | undefined;
}) {
  const { entry, item, detail, onClosed } = input;
  const { environmentId, threadId } = entry;
  const gt = useGT();
  const threadRef = { environmentId, threadId };
  const { thread, workspaceRoot } = useWorkspaceRoot(threadRef);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const exchange = useInboxExchange(entry, item);
  /** Its bot has the user's words, and may be rewriting the very thing they would answer. */
  const working = exchange.workingSince !== null;
  const run = detail.talkRun;
  const answer = useInboxAnswer({
    item,
    detail,
    threadRef,
    thread,
    createdAt: entry.createdAt,
    canOperate: canOperate && input.current !== false && !working,
  });
  const { single, answers, answerable, blocked, typed, outcomeKey } = answer;
  const outcome = useAtomValue(inboxOutcomesAtom, (outcomes) => outcomes[outcomeKey] ?? "");
  const send = (values: ProviderUserInputAnswers, isDone = false) => {
    const prepared = answer.prepare(values);
    if (!prepared) return;
    inboxActions.answer(entry, item.requestId, prepared, prepared.answers, isDone);
    onClosed();
  };
  /** Typed words go to the bot and leave the item open. A live picker blocks its run, so it needs an answer. */
  const talks = detail.talks === true && item.responseMode === "message" && single !== null;
  // A choice made beside words or files that were there already goes out with them.
  const { picked } = answer;
  const both =
    single !== null &&
    (typed !== "" || answer.files > 0) &&
    picked.length > 0 &&
    sendsChoice(single);
  /** Sends what is picked and typed. */
  const submit = () => {
    if (answers && !answer.lacks)
      send(single && both ? { [single.id]: choiceWithWords(picked, typed) } : answers);
  };
  /** A task takes its outcome with whatever closes it. */
  const finish = (done: boolean) => {
    if (!single || !answerable || blocked) return;
    const words = [outcome.trim(), typed].filter(Boolean).join("\n\n");
    send(
      { [single.id]: forkTaskAnswer(words || (done ? "" : gt`Handing this back to you.`), done) },
      done,
    );
  };
  /** Approves the version there is now, as its option says. Nothing typed goes along. */
  const ship = (label: string) => {
    if (single && answerable && answer.lead !== "off") send({ [single.id]: label });
  };
  const withWords = (pick: string) => choiceWithWords([pick], typed);
  /** With `pick`, an answer that was pressed on an invite, and the words beside it. */
  const say = (draftKey: string, pick?: string) => {
    const attachments = uploadedFiles(draftKey, environmentId);
    if (attachments === null)
      return Dialog.alert(
        gt`Attachments are not ready`,
        gt`Wait for uploads to finish, or retry failed uploads.`,
      );
    const words = pick === undefined ? (answer.draft?.customAnswer ?? "") : withWords(pick);
    sendFromReplyBox(draftKey, (box) =>
      inboxActions.say(entry, item, words, { text: words, attachments }, undefined, box, pick),
    );
    // Whatever else was picked is answered with it, and must not go out later.
    if (single && pick !== undefined) for (const old of picked) answer.select(single, old);
    if (input.onSaid) input.onSaid();
    else onClosed();
  };
  /** Accepts the invite as it stands on screen. Nothing typed goes along. */
  const onAccept = (label: string) => {
    if (answer.accepts.includes(label) && answer.draftKey && answerable && answer.lead !== "off")
      say(answer.draftKey, label);
  };
  return {
    ...answer,
    onAccept,
    /** The title, the card and its button have said it, so the answers start without it. */
    isNamed: answer.ships.length > 0 && single !== null && forkShipRepeats(single, entry.title),
    canOperate: canOperate && input.current !== false,
    exchange,
    run,
    onStop: run ? () => void inboxActions.stop(entry, run) : undefined,
    talks,
    submit,
    finish,
    ship,
    /** What the reply box does: write to the bot, or answer where only an answer will do. */
    reply() {
      // It stays with its bot until the answer is in the calendar.
      if (single && staysWithBot(single) && answer.draftKey && answerable && picked.length > 0)
        say(answer.draftKey, picked[0]);
      else if (
        talks &&
        answer.draftKey &&
        !both &&
        (typed !== "" || answer.files > 0 || !picked.length)
      )
        say(answer.draftKey);
      else if (single?.forkTask && !single.forkSignInInstanceId) finish(false);
      else submit();
    },
    place: { environmentId, threadId, workspaceRoot },
    thread,
    outcome,
    stopped: answer.request.responseCapability === "not_resumable",
    ready: answerable && answers !== null && !blocked && !answer.lacks,
  };
}
export type InboxQuestion = ReturnType<typeof useInboxQuestion>;
