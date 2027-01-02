// fork: inbox. A request about the user's days, on the composer: events in each other's way, an invite,
// or times to offer. The days stand over what can be said, and take what that leaves.
import { forkWindowLabel } from "@t3tools/client-runtime/state/fork-calendar-text";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkInviteProgress } from "@t3tools/client-runtime/state/fork-invite";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import type { ForkCalendar, ForkTimeWindow } from "@t3tools/contracts/forkCalendar";
import { useGT, useMessages } from "gt-react-native";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import { useForkTimes } from "../../state/fork-times";
import type { ForkQuestions, useForkQuestionAnswer } from "../../state/use-fork-questions";
import { InboxCalendar, InboxTimeSheet, useCalendarWords } from "../inbox/InboxCalendar";
import { ClashDays, ClashSays, clashKeepsOnComposer } from "../inbox/InboxClash";
import { InviteAccept, InviteDay, inviteKeeps, InviteWhen } from "../inbox/InboxInvite";
import { ANSWER_CARD_HEAD, daysOverAnswers } from "./forkAnswerCardLayout";
import { QuestionMarkdown } from "./ForkQuestionCard";
import { ForkRequestTalk } from "./ForkRequestTalk";

/** How the answers stand under the days. */
export interface AnswersUnderDays {
  /** Without the answer that has a button of its own. */
  readonly request: ThreadPendingUserInput;
  readonly maxHeight: number;
  readonly onHeight: (height: number) => void;
  /** Only their names, as there is little room. */
  readonly isBrief: boolean;
  /** The card's name and its button have said the question already. */
  readonly isNamed: boolean;
  /** In place of the days. */
  readonly lead?: ReactNode;
  /** The button, where it scrolls with the answers. */
  readonly action?: ReactNode;
  readonly heading?: string;
}

interface Input {
  readonly questions: ForkQuestions;
  readonly answer: ReturnType<typeof useForkQuestionAnswer>;
  readonly request: ThreadPendingUserInput;
  /** The keyboard is up for the reply, so the days make room for what is written. */
  readonly isTyping: boolean;
  /** How tall the card may be with the keyboard down, and as it is now. Both with its name. */
  readonly resting: number;
  readonly now: number;
  /** Something on the card takes the place of the reply box. */
  readonly onWriting: (isWriting: boolean) => void;
  readonly children: (around: AnswersUnderDays) => ReactNode;
}

const LOADING = 200;

export function ForkDaysBody(props: Input) {
  const { opened } = props.answer;
  const calendar = opened?.questions[0]?.forkCalendar;
  return opened && calendar ? (
    <Times {...props} item={opened} calendar={calendar} />
  ) : (
    <OverAnswers {...props} />
  );
}

function OverAnswers(props: Input) {
  const { questions, answer, request } = props;
  const gt = useGT();
  const m = useMessages();
  const { fontScale } = useWindowDimensions();
  const [answers, setAnswers] = useState(0);
  const [drawn, setDrawn] = useState({ days: 0, action: 0 });
  const keep = (part: keyof typeof drawn, height: number) =>
    setDrawn((known) =>
      Math.abs(known[part] - height) < 1 ? known : { ...known, [part]: height },
    );
  const { nowMs } = questions;
  const item = answer.opened;
  const own = item?.questions[0];
  const { forkClash: clash, forkInvite: invite } = own ?? {};
  const pick = answer.picked[0];
  const accepts = request.questions[0]?.forkFacts?.accepts;
  const accept =
    invite && accepts !== undefined ? (
      <InviteAccept
        invite={invite}
        nowMs={nowMs}
        disabled={
          !questions.canOperate ||
          questions.conflict !== null ||
          questions.isDone(request.requestId) ||
          request.responseCapability === "not_resumable"
        }
        lead={answer.lead}
        progress={forkInviteProgress(
          { talk: item?.forkTalk, invite, bot: gt`The scheduler`, revision: own?.forkRevision },
          m,
        )}
        isWaiting={questions.exchangeOf(request).workingSince !== null}
        label={accepts}
        onAccept={answer.accept}
      />
    ) : null;
  const room = daysOverAnswers({
    body: props.resting - ANSWER_CARD_HEAD - (accept ? Math.max(drawn.action, 76) : 0),
    least: clash ? clashKeepsOnComposer(clash) : invite ? inviteKeeps(invite) : LOADING,
    answers,
    fontScale,
    // The question of an invite is its name, and its two answers are short.
    answersLeast: invite ? 92 : undefined,
  });
  const isAboutDays = clash !== undefined || invite !== undefined;
  const days = !props.isTyping && (!item || isAboutDays) ? room.days : null;
  const pinned = days === null ? 0 : Math.max(days, drawn.days) + (accept ? drawn.action : 0);
  const shown = {
    ...request,
    questions: request.questions.map((question) => ({
      ...question,
      options: question.options.filter(({ label }) => label !== accepts),
    })),
  };
  const isLow = isAboutDays && room.days === null;
  return (
    <View className="shrink">
      {days === null ? null : (
        <>
          <View
            // Its words can take another line than it counts with.
            onLayout={({ nativeEvent }) => keep("days", nativeEvent.layout.height)}
            className={isAboutDays ? "border-b border-border" : "items-center justify-center"}
            style={isAboutDays ? undefined : { height: LOADING }}
          >
            {clash ? (
              <ClashDays clash={clash} pick={pick} nowMs={nowMs} room={days} />
            ) : invite ? (
              <InviteDay invite={invite} nowMs={nowMs} room={days} />
            ) : (
              <AppActivityIndicator colorClassName="accent-icon" />
            )}
          </View>
          {accept ? (
            <View onLayout={({ nativeEvent }) => keep("action", nativeEvent.layout.height)}>
              {accept}
            </View>
          ) : null}
        </>
      )}
      {props.children({
        request: shown,
        maxHeight: props.resting - pinned,
        onHeight: setAnswers,
        isBrief: isAboutDays && room.isBrief,
        ...(accept && !room.isBrief ? { heading: gt`Instead of accepting` } : {}),
        isNamed: accept !== null,
        ...(isLow
          ? {
              lead: (
                <View className="px-4 pb-1">
                  {clash ? (
                    <ClashSays clash={clash} pick={pick} isSmall />
                  ) : invite ? (
                    <InviteWhen invite={invite} nowMs={nowMs} isSmall />
                  ) : null}
                </View>
              ),
            }
          : {}),
        ...(isLow && accept ? { action: accept } : {}),
      })}
    </View>
  );
}

/** Under the button. A day that is lower than this shows too little of itself. */
const CALENDAR = { least: 250, beside: 150 };

/** The user's own days with the times to offer on them, and the button that hands those to the bot. */
function Times(
  props: Input & { readonly item: ForkInboxQuestionItem; readonly calendar: ForkCalendar },
) {
  const { questions, answer, request, item, calendar } = props;
  const words = useCalendarWords();
  const times = useForkTimes(questions.entryOf(request), item);
  const [selected, setSelected] = useState<ForkTimeWindow | null>(null);
  const [heights, setHeights] = useState({ about: 0, sheet: 0 });
  const keep = (part: keyof typeof heights, height: number) =>
    setHeights((known) =>
      Math.abs(known[part] - height) < 1 ? known : { ...known, [part]: height },
    );
  const disabled =
    !questions.canOperate ||
    questions.conflict !== null ||
    questions.isDone(request.requestId) ||
    request.responseCapability === "not_resumable";
  const open = disabled ? null : selected;
  const isOpen = open !== null;
  const tell = useEffectEvent((next: boolean) => props.onWriting(next));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the hours of an open time stand where the reply box was, which is no part of this card and comes back however the card goes
  useEffect(() => {
    if (!isOpen) return;
    tell(true);
    return () => tell(false);
  }, [isOpen]);
  const { forkContext } = item.questions[0]!;
  const ref = questions.ref!;
  if (props.isTyping)
    return (
      <View className="gap-1 px-4 pb-2.5">
        {times.windows.map((window) => (
          <AppText key={window.start} textRole="footnote" className="tabular-nums">
            {forkWindowLabel(window, words)}
          </AppText>
        ))}
      </View>
    );
  const body = (open ? props.now : props.resting) - ANSWER_CARD_HEAD;
  // The bot's sentence gives way first, and then, beside open hours, the days themselves.
  const about = open ? 0 : Math.max(0, Math.min(heights.about, body - CALENDAR.least));
  const room = body - about - (open ? heights.sheet : 0);
  return (
    <View className="shrink">
      {open ? null : (
        <ScrollView
          nestedScrollEnabled
          alwaysBounceVertical={false}
          style={{ flexGrow: 0, maxHeight: about }}
          contentContainerClassName="gap-2 px-4 pb-1"
          onContentSizeChange={(_width, height) => keep("about", height)}
        >
          <ForkRequestTalk questions={questions} request={request} />
          {forkContext ? (
            <QuestionMarkdown value={forkContext} {...ref} workspaceRoot={null} scale={0.94} />
          ) : null}
        </ScrollView>
      )}
      {open && room < CALENDAR.beside ? null : (
        <InboxCalendar
          calendar={calendar}
          times={times}
          nowMs={questions.nowMs}
          disabled={disabled}
          lead={answer.lead}
          selected={open}
          onSelect={setSelected}
          onWrite={(windows, labels) => answer.offerTimes(item, windows, labels)}
          room={room}
        />
      )}
      {open ? (
        <InboxTimeSheet
          isFlat
          calendar={calendar}
          times={times}
          window={open}
          disabled={disabled}
          onSelect={setSelected}
          onHeight={(height) => keep("sheet", height)}
        />
      ) : null}
    </View>
  );
}
