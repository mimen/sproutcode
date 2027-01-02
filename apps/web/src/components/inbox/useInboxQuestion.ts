import {
  buildPendingUserInputAnswers,
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
  resolvePendingUserInputAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  asksWords,
  choiceWithWords,
  lacksWords,
  pickedTags,
  sendsChoice,
} from "@t3tools/client-runtime/state/fork-answering";
import { forkItemLead, forkShipRepeats } from "@t3tools/client-runtime/state/fork-item";
import { forkAccepts } from "@t3tools/client-runtime/state/fork-invite";
import { sendName, shelfWords, withForkShelf } from "@t3tools/client-runtime/state/fork-answers";
import { forkTaskAnswer } from "@t3tools/client-runtime/state/fork-bots";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  seedUserInputDraftAnswers,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { usePendingUserInputAnswers } from "../../questionAttachments";
import type { PendingUserInput } from "../../session-logic";
import { inboxThreadRef } from "../../state/forkInbox";
import { useEnvironment } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { useForkAnswerFiles } from "../chat/forkAnswerFiles";
import { useReturnedNote } from "../chat/useReturnedNote";
import { pickOption, readPicked, writeReply } from "../chat/forkQuestionDrafts";
import { isAnsweredOnCard, staysWithBot } from "@t3tools/contracts/forkInbox";
import { isInboxSettling } from "./inboxClicks";
import { useInboxOutcomes } from "./inboxSession";
import { useInboxExchange, useInboxReplyBox } from "./InboxTalk";
import type { InboxActions } from "./useInboxActions";
import { useThreadCwd } from "./useThreadCwd";

const NO_DRAFTS: Record<string, PendingUserInputDraftAnswer> = {};
type Question = PendingUserInput["questions"][number];

/**
 * What answers an open question, wherever its card is: on its own page, in a report, and in the
 * reply box of either. The draft lives in the app's stores, so all of them hold the same one.
 */
export function useInboxQuestion(input: {
  entry: ForkInboxEntry;
  item: ForkInboxQuestionItem;
  detail: ForkInboxItemResult;
  actions: InboxActions;
  /** It was answered or written about, and leaves the list. */
  onClosed: (entry: ForkInboxEntry) => void;
}) {
  const { entry, item, detail, actions, onClosed } = input;
  const gt = useGT();
  const threadRef = inboxThreadRef(entry);
  const { environmentId, threadId } = threadRef;
  const { requestId } = item;

  const draftKey = userInputDraftKey(environmentId, threadId, requestId);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? NO_DRAFTS);
  const drafts = seedUserInputDraftAnswers(item.questions, stored);
  const files = useForkAnswerFiles(
    threadRef,
    requestId,
    item.questions.map(({ id }) => id),
  );
  const outcome = useInboxOutcomes((state) => state[draftKey] ?? "");
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const supportsAttachments = (useEnvironment(environmentId)?.serverConfig ?? null) !== null;
  const cwd = useThreadCwd(threadRef);
  const m = useMessages();
  /** Typed words go to the bot and leave the item open. A live picker blocks its run, so it needs an answer. */
  const talks =
    detail.talks === true && item.responseMode === "message" && item.questions.length === 1;
  const plain: PendingUserInput = {
    requestId,
    createdAt: entry.createdAt,
    questions: item.questions.map((one) => ({ ...one, multiSelect: one.multiSelect ?? false })),
    ...(item.responseMode ? { responseMode: item.responseMode } : {}),
    responseCapability: detail.responseCapability ?? "message",
    // Dismissing sits with the page's own actions.
    dismissible: false,
  };
  const request = talks ? withForkShelf(plain, m) : plain;
  const single = request.questions.length === 1 ? request.questions[0]! : null;
  const facts = single?.forkFacts;
  const exchange = useInboxExchange(entry, item);
  const box = useInboxReplyBox(entry, item, (single && drafts[single.id]?.customAnswer) ?? "");
  useReturnedNote({
    threadRef,
    requestId,
    question: single,
    talk: item.forkTalk,
    words: (single && stored[single.id]?.customAnswer) ?? "",
  });
  /** Its bot has the user's words, and may be rewriting the very thing they would answer. */
  const working = exchange.workingSince !== null;
  const answerable = canOperate && request.responseCapability !== "not_resumable" && !working;
  const run = detail.talkRun;

  const type = (question: Question, value: string) =>
    writeReply(threadRef, requestId, question, value);

  /** What is there for one question. Words drawn as said are no part of an answer beside them. */
  const given = (question: Question) => {
    const words = box.hidden ? "" : (drafts[question.id]?.customAnswer?.trim() ?? "");
    const fileCount = box.hidden ? 0 : (files.counts[question.id] ?? 0);
    const picked = normalizeSelectedOptionValues(
      question,
      stored[question.id]?.selectedOptionValues,
    );
    return { picked, words, fileCount, holdsWords: words !== "" || fileCount > 0 };
  };
  /** Words go beside a choice. Beside one that has to go out as it stands, they go alone. */
  const goesTogether = (question: Question) => {
    const { picked, words } = given(question);
    return picked.length > 0 && words !== "" && sendsChoice(question);
  };
  const choiceOf = (question: Question) => ({
    ...drafts[question.id],
    attachmentCount: given(question).fileCount,
    ...(box.hidden || goesTogether(question) ? { customAnswer: "" } : {}),
  });
  const built = buildPendingUserInputAnswers(
    request.questions,
    Object.fromEntries(request.questions.map((question) => [question.id, choiceOf(question)])),
  );
  const answers = built && {
    ...built,
    ...Object.fromEntries(
      request.questions.filter(goesTogether).map((question) => {
        const { picked, words } = given(question);
        return [question.id, choiceWithWords(picked, words)];
      }),
    ),
  };
  const ready = answerable && answers !== null && !files.blocked;
  const send = (values: NonNullable<typeof answers>) => {
    actions.answer(entry, requestId, () => files.prepare(draftKey, stored, values), values);
    onClosed(entry);
  };
  /** With `pick`, an answer that stays with the bot until it is done, and the words beside it. */
  const say = (pick?: string) => {
    if (!single) return;
    const typed = pick !== undefined && box.hidden ? "" : (drafts[single.id]?.customAnswer ?? "");
    // Pressed on the card, it goes whatever else was picked.
    const shelved = pick === undefined ? shelfWords(given(single).picked[0], typed) : null;
    const words = shelved ?? (pick === undefined ? typed : choiceWithWords([pick], typed.trim()));
    actions.say(
      entry,
      item,
      words,
      async () => {
        const prepared = await files.prepare(draftKey, stored, { [single.id]: words });
        if ("error" in prepared) return prepared;
        const said = prepared.answers[single.id];
        return {
          text: typeof said === "string" ? said : words,
          attachments: prepared.attachmentsByQuestionId?.[single.id] ?? [],
        };
      },
      () => {
        files.clear();
        const now = usePendingUserInputAnswers.getState()[draftKey]?.[single.id]?.customAnswer;
        if (now === typed) type(single, "");
        // Whatever else was picked is answered with it, and must not go out later.
        if (pick !== undefined || shelved !== null)
          for (const old of readPicked(threadRef, requestId, single))
            pickOption(threadRef, requestId, single, old);
      },
      undefined,
      pick,
    );
    onClosed(entry);
  };
  const lead = forkItemLead({
    isPicked: request.questions.some((question) => given(question).picked.length > 0),
    holdsUnsent: request.questions.some((question) => given(question).holdsWords),
  });
  const accepts = single ? forkAccepts(single) : [];
  /** Accepts the invite as it stands on screen. Nothing typed goes along. */
  const onAccept = (label: string) => {
    if (accepts.includes(label) && answerable && lead !== "off" && !isInboxSettling(window))
      say(label);
  };
  /** A task takes its outcome with whatever closes it. */
  const finish = (done: boolean) => {
    if (!single || !answerable || files.blocked) return;
    const words = [outcome.trim(), given(single).words].filter(Boolean).join("\n\n");
    send({
      [single.id]: forkTaskAnswer(words || (done ? "" : gt`Handing this back to you.`), done),
    });
  };

  // A provider's form asks several things at once, one after the other in the same place.
  const [step, setStep] = useState(0);
  const { questions } = request;
  const shown = questions[Math.min(step, questions.length - 1)]!;
  const isAnswered = (question: Question) =>
    resolvePendingUserInputAnswer(question, choiceOf(question)) !== null;
  /** The question after it, and at the end one that was passed over. */
  const next =
    questions[step + 1] ?? questions.find((other) => other !== shown && !isAnswered(other));
  const goTo = (question: Question) => setStep(questions.indexOf(question));
  const lacks = lacksWords(shown, {
    picked: given(shown).picked,
    words: given(shown).words,
    hasFiles: given(shown).fileCount > 0,
  });
  const canSubmit =
    !files.blocked &&
    !lacks &&
    (given(shown).holdsWords ||
      (answerable && (given(shown).picked.length > 0 || (!talks && isAnswered(shown)))));
  /** The arrow: a choice, with the words beside it, or the words alone. */
  const submit = () => {
    // The question before may have been answered by the first of two presses.
    if (isInboxSettling(window) || !canSubmit) return;
    if (next) return goTo(next);
    const { picked, holdsWords } = given(shown);
    const chooses = answerable && picked.length > 0 && sendsChoice(shown);
    // From the shelf it goes as words.
    if (chooses && shelfWords(picked[0], "") !== null) say();
    // It stays with its bot until the answer is in the calendar.
    else if (staysWithBot(shown) && chooses) say(picked[0]);
    else if (talks && holdsWords && !chooses) say();
    else if (ready) send(answers);
  };
  return {
    threadRef,
    cwd,
    single,
    /** Its question and options are on the reply box, not on a card. */
    onReplyBox:
      single === null || single.forkFacts?.accepts !== undefined || !isAnsweredOnCard(single),
    /** The one on the reply box, of the several a form can ask. */
    shown,
    words: given(shown).words,
    picked: given(shown).picked,
    canSubmit,
    /** What the reply box shows beside the words. Without an answer to give there is none. */
    pick: answerable
      ? {
          tags: pickedTags(shown, given(shown).picked),
          action: sendName(shown, given(shown).picked, m),
          asks: asksWords(shown, given(shown).picked),
          onClear: (value: string) => pickOption(threadRef, requestId, shown, value),
        }
      : undefined,
    step: questions.length > 1 ? { at: step + 1, of: questions.length } : null,
    onStep: (by: 1 | -1) => setStep((step + by + questions.length) % questions.length),
    onPick: (_: PendingUserInput, id: string, value: string) => {
      if (id !== shown.id || isInboxSettling(window)) return false;
      pickOption(threadRef, requestId, shown, value);
      return next !== undefined && readPicked(threadRef, requestId, shown).length > 0;
    },
    /** A moment after the pick, unless something was typed in between. */
    onNext: () => {
      if (next) goTo(next);
    },
    submit,
    lead,
    accepts,
    onAccept,
    /** The title, the card and its button have said it, so the answers start without it. */
    isNamed: single !== null && forkShipRepeats(single, entry.title),
    facts,
    request,
    draftKey,
    drafts,
    files,
    outcome,
    supportsAttachments,
    canOperate,
    answerable,
    exchange,
    box,
    run,
    onStop: run ? () => void actions.stop(entry, run) : undefined,
    talks,
    say,
    type,
    finish,
  };
}
