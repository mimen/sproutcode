import { useAtomValue } from "@effect/atom-react";
import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";
import { forkBotDraftClarificationMessage } from "@t3tools/client-runtime/state/fork-bots";
import type {
  ForkInboxPreparedReply,
  ForkInboxSubject,
} from "@t3tools/client-runtime/state/fork-inbox-actions";
import { type ForkInboxTalkItem } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  type ForkInboxPagePlace,
  forkInboxPagesAround,
} from "@t3tools/client-runtime/state/fork-inbox-phone-stream";
import { forkInboxBriefingOf } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { forkInboxAllEntries } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  followForkInboxEntry,
  forkInboxTalkId,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxClosing,
  type ForkInboxDraftItem,
  type ForkInboxQuestionItem,
  type ForkInboxSecretItem,
  splitForkInboxPicture,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkInvitePressed, forkInviteProgress } from "@t3tools/client-runtime/state/fork-invite";
import { forkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { forkQuestionCalendar } from "@t3tools/client-runtime/state/fork-times";
import {
  forkRequestReasons,
  isForkAccessCard,
  takesForkFeedback,
} from "@t3tools/client-runtime/state/fork-item-feedback";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ForkInboxItemResult } from "@t3tools/contracts/forkInboxList";
import type { ForkTimeWindow } from "@t3tools/contracts/forkCalendar";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { isForkUpdateKey } from "@t3tools/contracts/forkUpdates";
import { withoutForkFacts, withoutForkPayment } from "@t3tools/contracts/forkInboxFacts";
import type { StaticScreenProps } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { Keyboard, Platform, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import type { AppBarAction, AppBarMenu, AppBarMenuItem } from "../../components/ui/AppBar.types";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Toolbar } from "../../components/ui/Toolbar";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  giveInboxFeedback,
  inboxActions,
  inboxSession,
  type InboxBots,
  inboxMessageDraftKey,
  useForkInbox,
  useForkInboxHistory,
  useForkInboxItem,
  useInboxBots,
} from "../../state/fork-inbox-list";
import { useArrangedInbox } from "../../state/fork-inbox-view";
import { forkRepeatsDays } from "@t3tools/client-runtime/state/fork-draft-days";
import { useForkTimes } from "../../state/fork-times";
import { useEnvironmentScope } from "../../state/session";
import { sendFromReplyBox } from "../../state/fork-reply-box";
import { setComposerDraftText } from "../../state/use-composer-drafts";
import { CommaDraftCard } from "../threads/CommaDraftCard";
import { CustomSnoozeSheet } from "../threads/CustomSnoozeSheet";
import { ForkAccessQuestion } from "../threads/ForkAccessQuestion";
import { ForkPriorAnswers } from "../threads/ForkPriorAnswers";
import { QUESTION_CARD, QuestionMarkdown } from "../threads/ForkQuestionCard";
import { ForkAccessCard } from "../threads/ForkAccessCard";
import { ForkPickTags } from "../threads/ForkPickTags";
import { ForkPullRequestCard } from "./ForkPullRequestCard";
import { useComposerDraft } from "../../state/use-composer-drafts";
import { InboxShipAction } from "./InboxItemAction";
import { InboxCalendar, InboxTimeSheet, useCalendarWords } from "./InboxCalendar";
import { InboxMessageDays } from "./InboxMessageDays";
import { InboxFactLine, useInboxDueHeading, useInboxKinds } from "./InboxFacts";
import {
  InboxClosedCard,
  InboxDraftQuestion,
  InboxItemError,
  InboxJumpButton,
  InboxReportLink,
  InboxSettledDraftCard,
} from "./InboxItemParts";
import { InboxClash } from "./InboxClash";
import { InboxInvite, InboxInviteFacts } from "./InboxInvite";
import { InboxMedia } from "./InboxMedia";
import { InboxPageFrame } from "./InboxPageFrame";
import { InboxUpdateItem, useInboxReading } from "./InboxUpdateItem";
import {
  InboxAnswerButton,
  InboxAnswerRow,
  InboxQuestionCard,
  useInboxPictures,
} from "./InboxQuestionCard";
import { InboxQuestionReply } from "./InboxQuestionReply";
import { InboxMessageReply, InboxReplyBox } from "./InboxReplyBox";
import { InboxReportItem } from "./InboxReportScreen";
import { InboxTalk, showsInboxTalk, talkAbout, useInboxExchange } from "./InboxTalk";
import { InboxSwipe } from "./InboxSwipe";
import { InboxTaskCard } from "./InboxTaskCard";
import { ForkPaymentFacts } from "../tasks/ForkPaymentCard";
import { InboxLineHost, InboxToast } from "./InboxToast";
import { inboxOutcomesAtom } from "./useInboxAnswer";
import { useInboxEntryMenu } from "./useInboxEntryMenu";
import { useInboxJump } from "./useInboxJump";
import { useInboxNavigation } from "./useInboxNavigation";
import { useInboxQuestion, useWorkspaceRoot } from "./useInboxQuestion";
import { useInboxSteps, useInboxTurn } from "./useInboxStep";
import { inBarOrder, useItemThumb } from "./useItemThumb";

export type InboxItemParams = {
  /** A request or an update, by its id. */
  readonly item: string;
  /** It is in the history rather than in the list. */
  readonly past?: boolean;
  /** It is an unread report, which asks nothing. */
  readonly report?: boolean;
  /** It was opened from its report, which is under it and comes back once it is closed. */
  readonly over?: boolean;
};

type Go = ReturnType<typeof useInboxNavigation>;

/** What the parts of a page need of the page. */
interface Page {
  readonly go: Go;
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly onBack: () => void;
  readonly toast: (bottom: number, above?: ReactNode, foot?: number) => ReactNode;
}
interface OpenPage extends Page {
  readonly entry: ForkInboxEntry;
  /** What a closed one offers. */
  readonly actions?: readonly AppBarAction[];
  readonly menus: readonly AppBarMenu[];
  readonly version: string;
  readonly notice: ReactNode;
  readonly onClosed: () => void;
}

export function InboxItemScreen({ route }: StaticScreenProps<InboxItemParams>) {
  // The key is the last line of an id, so a link to an update needs to say nothing else.
  const isUpdate = isForkUpdateKey(
    route.params.item.slice(route.params.item.lastIndexOf("\n") + 1),
  );
  return (
    <InboxLineHost>
      {isUpdate ? (
        <InboxUpdateItem id={route.params.item} />
      ) : route.params.report ? (
        <InboxReportItem id={route.params.item} />
      ) : route.params.past ? (
        <PastItem id={route.params.item} />
      ) : (
        <QueueItem id={route.params.item} over={route.params.over === true} />
      )}
    </InboxLineHost>
  );
}

function usePage(nowMs: number): Page {
  const go = useInboxNavigation();
  const bots = useInboxBots();
  return {
    go,
    bots,
    nowMs,
    onBack: () =>
      go.navigation.canGoBack() ? go.navigation.goBack() : go.navigation.navigate("Home"),
    toast: (bottom, above, foot) => <InboxToast bottom={bottom} above={above} foot={foot} />,
  };
}

function QueueItem({ id, over }: { readonly id: string; readonly over: boolean }) {
  const gt = useGT();
  const inbox = useForkInbox();
  const page = usePage(inbox.nowMs);
  const [snoozing, setSnoozing] = useState(false);
  // The entry stays readable once it left the list by someone else's hand.
  const [seen, setSeen] = useState<{
    readonly id: string;
    readonly entry: ForkInboxEntry;
  } | null>(null);
  const [was, setWas] = useState<ForkInboxPagePlace | undefined>(undefined);
  useInboxReading(id);
  const all = forkInboxAllEntries(inbox);
  const known = seen?.id === id ? seen.entry : null;
  const { entry, replaced, remember } = followForkInboxEntry(all, id, known);
  if (remember && remember !== known) setSeen({ id, entry: remember });
  const { data: detail, failed } = useForkInboxItem(entry);
  const { bots } = page;
  const list = useArrangedInbox(inbox);
  const around = forkInboxPagesAround(
    list.inbox,
    list.placed,
    list.arranged,
    entry ? forkInboxEntryId(entry) : id,
    was,
  );
  if (around.place.at !== was?.at || around.place.order !== was.order) setWas(around.place);
  const turnTo = useInboxTurn();
  /** The next one down opens, whatever it is. After the last one, the list. */
  const onClosed = () => {
    Keyboard.dismiss();
    if (around.next && !over) turnTo(around.next, "answer");
    else page.onBack();
  };
  if (!entry)
    return (
      <InboxPageFrame
        bot={gt`Inbox`}
        kind=""
        title=""
        version={id}
        onBack={page.onBack}
        renderFloating={(bottom) => page.toast(bottom)}
      >
        {inbox.reach.pending ? (
          <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
        ) : (
          <AppText className="px-1 text-foreground-muted">{gt`This is no longer open.`}</AppText>
        )}
      </InboxPageFrame>
    );
  const bot = bots.name(forkInboxBotKey(entry));
  return (
    <InboxSwipe id={id} previous={around.previous} next={around.next} onOpen={turnTo}>
      <WithMenu
        key={forkInboxTalkId(entry)}
        entry={entry}
        item={detail?.item}
        page={page}
        around={around}
        onClosed={onClosed}
        onCustomSnooze={() => setSnoozing(true)}
      >
        {(menus, menuVersion) => (
          <>
            <OpenItem
              {...page}
              entry={entry}
              detail={detail}
              failed={failed}
              menus={menus}
              version={JSON.stringify([
                forkInboxVersionId(entry),
                around.previous?.id,
                around.next?.id,
                menuVersion,
              ])}
              onClosed={onClosed}
              notice={
                replaced ? (
                  <AppText textRole="footnote" className="px-1 pb-3 text-foreground-muted">
                    {gt`${{ bot }} changed this while it was open. This is the current version.`}
                  </AppText>
                ) : null
              }
            />
            {snoozing ? (
              <CustomSnoozeSheet
                onClose={() => setSnoozing(false)}
                onSnooze={(until) => {
                  void inboxActions.snoozeEntry(entry, until);
                  onClosed();
                }}
              />
            ) : null}
          </>
        )}
      </WithMenu>
    </InboxSwipe>
  );
}

/** More or less like this on a request, open or from the history. */
function useEntryThumb(
  entry: ForkInboxEntry | ForkInboxHistoryEntry | null,
  item: ForkInboxItemResult["item"] | undefined,
  canOperate: boolean,
) {
  const m = useMessages();
  const isAccess =
    item?.type === "user_input_request" ? isForkAccessCard(item) : entry?.category === "access";
  return useItemThumb({
    reasons: entry && !isAccess && takesForkFeedback(entry) ? forkRequestReasons(m) : undefined,
    given: entry?.feedback,
    disabled: !canOperate,
    onGive: (given) => entry && void giveInboxFeedback(entry, given),
  });
}

/** The same menu a row has, as the page's bar shows it. */
function WithMenu(props: {
  readonly entry: ForkInboxEntry;
  readonly item: ForkInboxItemResult["item"] | undefined;
  readonly page: Page;
  readonly around: Parameters<typeof useInboxSteps>[0];
  readonly onClosed: () => void;
  readonly onCustomSnooze: () => void;
  readonly children: (menus: readonly AppBarMenu[], version: string) => ReactElement;
}) {
  const gt = useGT();
  const { entry, page } = props;
  const menu = useInboxEntryMenu({
    entry,
    bots: page.bots,
    nowMs: page.nowMs,
    onShowInChat: page.go.showInChat,
    onCustomSnooze: props.onCustomSnooze,
    onClosed: props.onClosed,
  });
  const thumb = useEntryThumb(entry, props.item, menu.canOperate);
  const steps = useInboxSteps(props.around);
  const toItem = (action: (typeof menu.actions)[number]): AppBarMenuItem => {
    const shared = {
      id: action.id ?? action.title,
      title: action.title,
      ...(typeof action.image === "string" ? { icon: action.image } : {}),
    };
    return action.subactions?.length
      ? {
          ...shared,
          ...(action.displayInline ? { inline: true } : {}),
          items: action.subactions.map(toItem),
        }
      : {
          ...shared,
          ...(action.subtitle ? { subtitle: action.subtitle } : {}),
          disabled: action.attributes?.disabled === true,
          onPress: () => menu.run(shared.id),
        };
  };
  // Putting it off is the one of these most used, so it has its own button.
  const snoozes = menu.canOperate && menu.snooze.length > 0;
  const items: AppBarMenuItem[] = [
    steps,
    ...menu.actions.filter(({ id }) => !snoozes || id !== "snooze").map(toItem),
    ...(menu.dismiss.length ? [{ id: "end", inline: true, items: menu.dismiss.map(toItem) }] : []),
  ];
  const more: AppBarMenu = {
    title: gt`More actions`,
    icon: "ellipsis",
    separateBackground: false,
    items,
  };
  const snooze: AppBarMenu = {
    title: gt({ context: "verb, snooze the thread" })`Snooze`,
    icon: "clock",
    separateBackground: false,
    items: menu.snooze.map(toItem),
  };
  const menus = [...thumb.menus, ...(snoozes ? [snooze] : []), more];
  return props.children(
    inBarOrder(menus),
    JSON.stringify([
      menu.canOperate,
      menu.actions.map(({ id }) => id),
      menu.snooze.length,
      thumb.version,
    ]),
  );
}

function OpenItem(
  props: OpenPage & { readonly detail: ForkInboxItemResult | null; readonly failed: boolean },
) {
  const { entry, detail } = props;
  const gt = useGT();
  const item = detail?.item;
  const news = entry.talk?.news;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the server that what its bot sent back is on screen, however it got there
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each time it comes back, not for each new entry object
    if (news) void inboxActions.seen(entry);
  }, [entry.environmentId, entry.threadId, entry.key, news]);
  if (entry.type === "wait") return <OtherItem {...props} item={null} />;
  if (!detail)
    return (
      <Framed {...props} loading={!props.failed}>
        <AppText className="px-1 text-foreground-muted">{gt`Could not be reached`}</AppText>
      </Framed>
    );
  if (item?.type === "user_input_request")
    return item.status === "waiting" ? (
      <QuestionItem key={item.requestId} {...props} detail={detail} item={item} />
    ) : (
      <ClosedQuestion {...props} detail={detail} item={item} />
    );
  if (item?.type === "comma_draft" && item.forkSettledAs)
    return <SettledDraft {...props} item={item} />;
  if (item?.type === "comma_draft" || item?.type === "secret_request")
    return <OtherItem key={item.id} {...props} item={item} />;
  return (
    <Framed {...props}>
      <AppText className="px-1 text-foreground-muted">
        {gt`This is no longer open. ${{ bot: props.bots.name(forkInboxBotKey(entry)) }} changed or closed it.`}
      </AppText>
    </Framed>
  );
}

/** Where an item stands with its bot, for the page to put on its reply box. */
function useTalk(
  props: Pick<Page, "bots" | "nowMs"> & {
    readonly entry: ForkInboxEntry | ForkInboxHistoryEntry;
  },
  item: ForkInboxTalkItem | null,
  detail: ForkInboxItemResult | null,
  /** Where the user writes about it, for words that come back to be edited. */
  draftKey: string | null,
) {
  const { entry } = props;
  const exchange = useInboxExchange(entry, item);
  const run = detail?.talkRun;
  return {
    working: exchange.workingSince !== null,
    onStop: run ? () => void inboxActions.stop(entry, run) : undefined,
    /** The bot has the words now, so the box is empty for the next ones. */
    say: (key: string, words: string, attachments: ForkInboxPreparedReply["attachments"]) => {
      if (!item) return;
      sendFromReplyBox(key, (box) =>
        inboxActions.say(entry, item, words, { text: words, attachments }, undefined, box),
      );
    },
    block: showsInboxTalk(exchange) ? (
      <InboxTalk
        entry={entry}
        exchange={exchange}
        run={run}
        bots={props.bots}
        onEdit={(words) => draftKey && setComposerDraftText(draftKey, words)}
      />
    ) : null,
  };
}
type Talk = ReturnType<typeof useTalk>;

/** One box for the life of an item, so half a message survives a rewrite. */
const messageDraftKey = (entry: ForkInboxSubject, about: ForkInboxTalkItem | null) =>
  inboxMessageDraftKey(about ? talkAbout(entry, about) : forkInboxVersionId(entry));

function Brief(props: {
  readonly text: string;
  readonly environmentId: ForkInboxEntry["environmentId"];
  readonly threadId: ForkInboxEntry["threadId"];
  readonly workspaceRoot: string | null;
}) {
  const { text, ...place } = props;
  return (
    <View className="px-1 pb-3.5">
      <QuestionMarkdown value={text} {...place} />
    </View>
  );
}

/** Under a title: what is known of the question, and the report it came out of. */
function FactsAndReport(props: {
  readonly report: ForkInboxBriefingEntry | undefined;
  readonly children: ReactNode;
}) {
  return props.report ? (
    <View className="flex-row flex-wrap items-center justify-between gap-x-4">
      {props.children}
      <InboxReportLink report={props.report} />
    </View>
  ) : (
    props.children
  );
}

/** Whose it is, for the bar, and when it is due or was. */
function usePageSource(
  { bots, nowMs, go }: Pick<Page, "bots" | "nowMs" | "go">,
  entry: ForkInboxEntry | ForkInboxHistoryEntry,
  due?: string,
  expired?: boolean,
) {
  const key = forkInboxBotKey(entry);
  return {
    name: bots.name(key),
    bot: bots.of(key),
    ...useInboxDueHeading(nowMs)(due, expired),
    onPress: () => go.openThread({ environmentId: entry.environmentId, threadId: entry.threadId }),
  };
}

function Framed(
  props: Pick<
    OpenPage,
    "entry" | "bots" | "nowMs" | "go" | "onBack" | "toast" | "version" | "actions" | "menus"
  > & {
    readonly children: ReactNode;
    readonly loading?: boolean;
    /** Only where the request says another than its row. */
    readonly due?: string | undefined;
    readonly pinned?: ReactNode;
    readonly jump?: ReturnType<typeof useInboxJump> | undefined;
    readonly facts?: ReactNode;
    readonly talk?: Talk | undefined;
    readonly renderReply?:
      | ((onHeight: (height: number) => void, room: number | null) => ReactNode)
      | undefined;
  },
) {
  const gt = useGT();
  const kinds = useInboxKinds();
  const { jump } = props;
  return (
    <InboxPageFrame
      source={usePageSource(props, props.entry, props.due ?? props.entry.due)}
      loading={props.loading === true}
      {...(jump ? { scrollRef: jump.ref, onScroll: jump.onScroll } : {})}
      pinned={props.pinned}
      talk={props.talk?.block}
      bot={props.bots.name(forkInboxBotKey(props.entry))}
      kind={kinds(props.entry.category)}
      title={props.entry.title}
      facts={props.facts}
      {...(props.actions ? { actions: props.actions } : {})}
      menus={props.menus}
      version={props.version}
      onBack={props.onBack}
      renderReply={props.renderReply}
      renderFloating={(bottom, foot) =>
        props.toast(
          bottom,
          jump?.below ? <InboxJumpButton label={gt`Show options`} onPress={jump.show} /> : null,
          foot,
        )
      }
    >
      {props.children}
    </InboxPageFrame>
  );
}

/** A decision, a task or a sign-in: everything answered on a request. */
function QuestionItem(
  props: OpenPage & {
    readonly detail: ForkInboxItemResult;
    readonly item: ForkInboxQuestionItem;
  },
) {
  const { entry, item, detail, bots, nowMs } = props;
  const gt = useGT();
  const m = useMessages();
  const { environmentId, threadId } = entry;
  const threadRef = { environmentId, threadId };
  const bot = bots.name(forkInboxBotKey(entry));
  const question = useInboxQuestion({
    entry,
    item,
    detail,
    onClosed: props.onClosed,
  });
  const { request, single, answerable, blocked, typed, files, thread, stopped } = question;
  const { talks, canOperate } = question;
  const talk = useTalk(props, item, detail, question.draftKey ?? messageDraftKey(entry, item));
  const facts = item.questions[0]?.forkFacts;
  const signIn = single?.forkSignInInstanceId;
  const task = single?.forkTask === true && !signIn;
  const context = single?.forkContext
    ? task
      ? withoutForkFacts(single.forkContext, facts?.facts)
      : withoutForkPayment(single.forkContext, facts?.payment)
    : (detail.context ?? []).join("\n\n");
  const calendar = task ? null : forkQuestionCalendar(single);
  const times = useForkTimes(entry, item);
  const { accepts } = question;
  const invite = accepts.length > 0 ? single?.forkInvite : undefined;
  const isWaiting = question.exchange.workingSince !== null;
  const progress = forkInviteProgress(
    { talk: item.forkTalk, accepts, bot, revision: single?.forkRevision },
    m,
  );
  const [opened, setOpened] = useState<{ of: string; window: ForkTimeWindow } | null>(null);
  // Another version of the request has other times, and none of them is open.
  const openTime = calendar && answerable && opened?.of === single?.id ? opened!.window : null;
  const setOpenTime = (window: ForkTimeWindow | null) =>
    setOpened(window && single ? { of: single.id, window } : null);
  const { text, picture } = splitForkInboxPicture(context);
  const markdown = (value: string) => <QuestionMarkdown value={value} {...question.place} />;
  const images = useInboxPictures(question);
  const pictured = images.pictures.size > 0;
  const picked = single?.options.filter((option) =>
    question.picked.includes(option.value ?? option.label.trim()),
  );
  /** The reply box sends the answer, so the card has no button of its own. */
  const hasBox = question.draftKey !== null && thread !== null;
  /** The answers sit on the reply box. A calendar, a task and a sign-in keep their own card. */
  const attached = hasBox && !calendar && !signIn && !task ? single : null;
  /** Something to send: words, files or an answer. */
  const ready =
    (typed !== "" || files > 0 || (answerable && question.picked.length > 0)) &&
    !question.lacks &&
    !blocked;
  // The choices can start below a tall picture, out of sight.
  const jump = useInboxJump();
  const jumps = picture !== null && single !== null && !task && !attached;
  return (
    <Framed
      jump={jumps ? jump : undefined}
      // The card runs on under the page, and its last row stays in view above the reply box.
      pinned={
        pictured && !hasBox ? (
          <View className="h-[60px] flex-row items-center gap-3 rounded-b-[20px] border border-border bg-subtle pl-4 pr-2.5">
            <AppText textRole="body" numberOfLines={1} className="min-w-0 flex-1">
              {picked?.map((option) => recommendedOption(option).label).join(", ")}
            </AppText>
            <InboxAnswerButton question={question} />
          </View>
        ) : null
      }
      {...props}
      due={single?.forkReportDue}
      talk={openTime ? undefined : talk}
      facts={
        <FactsAndReport report={forkInboxBriefingOf(detail, entry)}>
          <View className="flex-row flex-wrap items-center gap-x-4 gap-y-1">
            {calendar ? (
              <View className="flex-row items-center gap-1.5">
                <SymbolView name="clock" size={13} tintColorClassName="accent-foreground-muted" />
                <AppText textRole="footnote" className="text-foreground-muted">
                  {gt`${{ count: calendar.minutes }} min`}
                </AppText>
              </View>
            ) : null}
            {invite ? <InboxInviteFacts invite={invite} /> : null}
            <InboxFactLine
              dated
              due={single?.forkReportDue}
              facts={single ? facts : undefined}
              nowMs={nowMs}
            />
          </View>
        </FactsAndReport>
      }
      renderReply={(onHeight, room) =>
        calendar && openTime ? (
          <InboxTimeSheet
            calendar={calendar}
            times={times}
            window={openTime}
            disabled={!answerable}
            onSelect={setOpenTime}
            onHeight={onHeight}
          />
        ) : attached && question.draftKey && thread ? (
          <InboxQuestionReply
            entry={entry}
            question={question}
            asked={attached}
            images={images}
            thread={thread}
            draftKey={question.draftKey}
            bot={bot}
            ready={ready}
            disabled={talks ? !canOperate : !answerable}
            onStop={talk.onStop}
            onHeight={onHeight}
            room={room}
          />
        ) : question.draftKey && thread ? (
          <InboxReplyBox
            thread={thread}
            bot={bot}
            draftKey={question.draftKey}
            ready={ready}
            asksWords={question.asks}
            target={
              <ForkPickTags
                tags={question.tags}
                disabled={!answerable}
                onClear={(value) => single && question.select(single, value)}
              />
            }
            disabled={talks ? !canOperate : !answerable}
            onStop={talk.onStop}
            onHeightChange={onHeight}
            onSend={question.reply}
          />
        ) : (
          <InboxMessageReply
            entry={entry}
            bot={bot}
            draftKey={messageDraftKey(entry, talks ? item : null)}
            talk={talks ? talk : undefined}
            onSent={props.onClosed}
            onHeight={onHeight}
          />
        )
      }
    >
      {props.notice}
      {single && facts?.payment ? <ForkPaymentFacts payment={facts.payment} /> : null}
      {text ? <Brief text={text} {...question.place} /> : null}
      {picture ? (
        <View className="mb-3.5 overflow-hidden rounded-2xl">{markdown(picture)}</View>
      ) : null}
      <InboxMedia
        key={`media:${single?.id}`}
        media={facts?.media}
        threadRef={threadRef}
        className="mb-3.5"
        // Where there is Ship, the answers fold instead.
        staysClear={attached !== null && question.ships.length === 0 && !invite}
      />
      <ForkPullRequestCard
        threadRef={threadRef}
        item={item}
        className="mb-3.5"
        onClosed={props.onClosed}
        action={
          question.ships.length > 0 ? (
            <InboxShipAction
              ships={question.ships}
              lead={question.lead}
              disabled={!answerable}
              onShip={question.ship}
            />
          ) : null
        }
      />
      {single?.forkClash ? (
        <InboxClash
          key={`clash:${single.id}`}
          clash={single.forkClash}
          // While its bot has it, the answer that was given.
          pick={question.picked[0] ?? (isWaiting ? forkInvitePressed(item.forkTalk) : undefined)}
          progress={progress}
          nowMs={nowMs}
        />
      ) : null}
      {invite ? (
        <InboxInvite
          key={`invite:${single?.id}`}
          invite={invite}
          nowMs={nowMs}
          disabled={!answerable}
          lead={question.lead}
          progress={progress}
          isWaiting={isWaiting}
          accepts={accepts}
          onAccept={question.onAccept}
        />
      ) : null}
      <InboxItemError entry={entry} />
      {calendar ? (
        <InboxCalendar
          // Another version starts from its own times, on its own days.
          key={`times:${single?.id}`}
          calendar={calendar}
          times={times}
          nowMs={nowMs}
          disabled={!answerable}
          lead={question.lead}
          selected={openTime}
          onSelect={setOpenTime}
          onWrite={(windows, labels) => {
            inboxActions.offerTimes(entry, item, windows, labels);
            props.onClosed();
          }}
        />
      ) : single && (single.forkSignInInstanceId || (task && single.forkPreparedAction)) ? (
        <ForkAccessQuestion
          threadRef={threadRef}
          requestId={item.requestId}
          question={single}
          place={{
            disabled: !answerable,
            onDone: () => question.finish(true),
            onDecline: () => {
              inboxActions.dismiss(entry, item);
              props.onClosed();
            },
          }}
        />
      ) : task && single ? (
        <InboxTaskCard
          question={single}
          outcome={question.outcome}
          onOutcome={(value) =>
            appAtomRegistry.update(inboxOutcomesAtom, (outcomes) => ({
              ...outcomes,
              [question.outcomeKey]: value,
            }))
          }
          disabled={!answerable || blocked}
          onDone={() => question.finish(true)}
          onHandBack={() => question.finish(false)}
        />
      ) : attached ? null : (
        <View className="gap-3" onLayout={({ nativeEvent }) => jump.setPlace(nativeEvent.layout.y)}>
          {request.questions.map((asked) => (
            <InboxQuestionCard
              key={asked.id}
              question={question}
              asked={asked}
              images={images}
              openEnded={pictured && !hasBox}
            >
              {single === null && asked.allowCustomAnswer !== false ? (
                <View className="px-4 pb-3">
                  <AppTextInput
                    accessibilityLabel={gt`Other answer for ${{ header: asked.header }}`}
                    placeholder={gt`Write your own answer`}
                    value={question.drafts[asked.id]?.customAnswer ?? ""}
                    editable={answerable}
                    onChangeText={(value) => question.type(asked.id, value)}
                  />
                </View>
              ) : null}
              {single && !pictured && !hasBox ? <InboxAnswerRow question={question} /> : null}
            </InboxQuestionCard>
          ))}
          {single === null ? (
            <View className="flex-row justify-end">
              <Button
                size="compact"
                tone="primary"
                label={gt`Submit answers`}
                disabled={!question.ready}
                onPress={question.submit}
              />
            </View>
          ) : null}
        </View>
      )}
      {(single?.forkRevision ?? 0) > 1 && !calendar ? (
        <View className="px-1 pt-2">
          <ForkPriorAnswers
            disabled={!answerable}
            environmentId={environmentId}
            threadId={threadId}
            request={request}
          />
        </View>
      ) : null}
      {stopped ? (
        <AppText textRole="footnote" className="px-1 pt-3 text-foreground-muted">
          {gt`This question can no longer be answered here. Open the thread.`}
        </AppText>
      ) : null}
      {images.viewer}
    </Framed>
  );
}

const projected = (item: ForkInboxDraftItem | ForkInboxSecretItem) =>
  ({
    item,
    visibility: "local",
    sourceThreadId: item.threadId,
  }) as OrchestrationV2ProjectedTurnItem;

/** A message to send, a secret to enter, or work only the user can finish in the thread. */
function OtherItem(
  props: OpenPage & {
    readonly detail: ForkInboxItemResult | null;
    readonly item: ForkInboxDraftItem | ForkInboxSecretItem | null;
  },
) {
  const { entry, item, bots, nowMs, detail } = props;
  const gt = useGT();
  const { environmentId, threadId } = entry;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const { workspaceRoot } = useWorkspaceRoot({ environmentId, threadId });
  const { colors } = useControlTheme();
  const bot = bots.name(forkInboxBotKey(entry));
  const draft = item?.type === "comma_draft" ? item : null;
  const secret = item?.type === "secret_request" ? item : null;
  const about = detail?.talks === true ? draft : null;
  const talk = useTalk(props, draft, detail, messageDraftKey(entry, about));
  const box = useComposerDraft(messageDraftKey(entry, about));
  const lead = forkItemLead({
    isPicked: false,
    holdsUnsent: box.text.trim() !== "" || box.attachments.length > 0,
  });
  const version = forkInboxVersionId(entry);
  const isUnconfirmed = useAtomValue(inboxSession.stateAtom, (state) =>
    state.unconfirmed.has(version),
  );
  const asks = draft?.draftStatus === "open" && !talk.working ? draft.forkQuestion : undefined;
  const context = asks?.forkContext ?? draft?.forkContext;
  const words = useCalendarWords();
  const days = draft ? detail?.days : undefined;
  const repeatsDays =
    days !== undefined &&
    context !== undefined &&
    forkRepeatsDays(days, context, gt`The times you picked`, words);
  return (
    <Framed
      {...props}
      talk={talk}
      facts={<InboxFactLine dated due={entry.due} facts={entry} nowMs={nowMs} />}
      renderReply={(onHeight) => (
        <InboxMessageReply
          entry={entry}
          bot={bot}
          draftKey={messageDraftKey(entry, about)}
          talk={about ? talk : undefined}
          onSent={props.onClosed}
          onHeight={onHeight}
          {...(draft
            ? { write: (reply: string) => forkBotDraftClarificationMessage(draft, reply) }
            : {})}
        />
      )}
    >
      {props.notice}
      {context?.trim() && !repeatsDays ? (
        <Brief
          text={context}
          environmentId={environmentId}
          threadId={threadId}
          workspaceRoot={workspaceRoot}
        />
      ) : null}
      <InboxItemError entry={entry} />
      {draft && asks ? (
        <InboxDraftQuestion
          key={asks.question}
          question={asks}
          disabled={!canOperate}
          onAnswer={(words) => {
            inboxActions.say(entry, draft, words, { text: words, attachments: [] });
            props.onClosed();
          }}
        />
      ) : draft ? (
        <InboxMessageDays key={draft.id} days={days} nowMs={nowMs}>
          <CommaDraftCard
            threadId={draft.threadId}
            environmentId={environmentId}
            projectedItem={projected(draft)}
            page={{
              held: talk.working,
              lead,
              onRelease: isUnconfirmed ? () => inboxSession.release(version) : undefined,
              onSend: (action) => {
                inboxActions.sendDraft(entry, draft, action);
                props.onClosed();
              },
            }}
          />
        </InboxMessageDays>
      ) : secret ? (
        <ForkAccessCard
          threadId={secret.threadId}
          environmentId={environmentId}
          projectedItem={projected(secret)}
          iconColor={colors["--color-icon-subtle"]}
          onPage={props.onClosed}
          held={lead === "off"}
        />
      ) : (
        <View className={`${QUESTION_CARD} flex-row items-center gap-3 px-4 py-3`}>
          <AppText textRole="body" className="min-w-0 flex-1">
            {gt`This waits for you in the bot's thread.`}
          </AppText>
          <Button
            size="compact"
            tone="primary"
            label={gt`Open thread`}
            onPress={() => props.go.openThread({ environmentId, threadId })}
          />
        </View>
      )}
    </Framed>
  );
}

/** A draft that was settled without sending it. It stays in Comma as it was. */
function SettledDraft(
  props: Omit<OpenPage, "entry" | "notice" | "onClosed" | "actions" | "menus"> &
    Partial<Pick<OpenPage, "actions" | "menus">> & {
      readonly entry: ForkInboxEntry | ForkInboxHistoryEntry;
      readonly item: ForkInboxDraftItem;
    },
) {
  const { entry, item, bots } = props;
  const { environmentId, threadId } = entry;
  const { workspaceRoot } = useWorkspaceRoot({ environmentId, threadId });
  const kinds = useInboxKinds();
  const bot = bots.name(forkInboxBotKey(entry));
  const talk = useTalk(props, item, null, messageDraftKey(entry, item));
  return (
    <InboxPageFrame
      source={usePageSource(props, entry)}
      bot={bot}
      kind={kinds(entry.category)}
      title={entry.title}
      {...(props.actions ? { actions: props.actions } : {})}
      {...(props.menus ? { menus: props.menus } : {})}
      version={props.version}
      onBack={props.onBack}
      talk={talk.block}
      renderReply={(onHeight) => (
        <InboxMessageReply
          entry={entry}
          bot={bot}
          draftKey={messageDraftKey(entry, item)}
          talk={talk}
          onHeight={onHeight}
        />
      )}
      renderFloating={(bottom) => props.toast(bottom)}
    >
      {item.forkContext ? (
        <View className="px-1 pb-3.5">
          <QuestionMarkdown
            value={item.forkContext}
            environmentId={environmentId}
            threadId={threadId}
            workspaceRoot={workspaceRoot}
          />
        </View>
      ) : null}
      <InboxSettledDraftCard entry={entry} item={item} />
    </InboxPageFrame>
  );
}

function ClosedQuestion(
  props: Omit<OpenPage, "entry" | "notice" | "onClosed"> & {
    readonly entry: ForkInboxEntry | ForkInboxHistoryEntry;
    readonly item: ForkInboxQuestionItem;
    readonly detail: ForkInboxItemResult;
    readonly trailing?: ReactNode;
  },
) {
  const { entry, item, bots, nowMs, go } = props;
  const { environmentId, threadId } = entry;
  const { workspaceRoot } = useWorkspaceRoot({ environmentId, threadId });
  const kinds = useInboxKinds();
  const bot = bots.name(forkInboxBotKey(entry));
  const question = item.questions[0];
  const talked = item.forkTalk ? item : null;
  const talk = useTalk(props, item, null, messageDraftKey(entry, talked));
  return (
    <InboxPageFrame
      source={usePageSource(
        props,
        entry,
        item.forkExpired ? question?.forkReportDue : undefined,
        true,
      )}
      talk={talk.block}
      bot={bot}
      kind={kinds(entry.category)}
      title={entry.title}
      {...(props.actions ? { actions: props.actions } : {})}
      menus={props.menus}
      trailing={props.trailing}
      version={props.version}
      onBack={props.onBack}
      renderReply={(onHeight) => (
        <InboxMessageReply
          entry={entry}
          bot={bot}
          draftKey={messageDraftKey(entry, talked)}
          talk={talked ? talk : undefined}
          onHeight={onHeight}
        />
      )}
      renderFloating={(bottom) => props.toast(bottom)}
      facts={
        <FactsAndReport report={forkInboxBriefingOf(props.detail, entry)}>
          {item.forkExpired ? (
            <InboxFactLine
              dated
              due={question?.forkReportDue}
              facts={question?.forkFacts}
              nowMs={nowMs}
              expired
            />
          ) : null}
        </FactsAndReport>
      }
    >
      {question?.forkContext ? (
        <View className="px-1 pb-3.5">
          <QuestionMarkdown
            value={question.forkContext}
            environmentId={environmentId}
            threadId={threadId}
            workspaceRoot={workspaceRoot}
          />
        </View>
      ) : null}
      <InboxMedia
        media={question?.forkFacts?.media}
        threadRef={{ environmentId, threadId }}
        className="mb-3.5"
      />
      <ForkPullRequestCard threadRef={{ environmentId, threadId }} item={item} className="mb-3.5" />
      <InboxClosedCard
        entry={entry}
        item={item}
        bot={bot}
        nowMs={nowMs}
        onShowInChat={(itemId) => go.showInChat({ ...entry, startedThreadId: undefined }, itemId)}
      />
    </InboxPageFrame>
  );
}

/** An entry from the history, which can be taken back. */
function PastItem({ id }: { readonly id: string }) {
  const gt = useGT();
  const m = useMessages();
  const { nowMs } = useForkInbox();
  const page = usePage(nowMs);
  const { rows, pending } = useForkInboxHistory();
  const [undoing, setUndoing] = useState(false);
  const entry = rows.find((row) => forkInboxEntryId(row) === id) ?? null;
  const { data: detail } = useForkInboxItem(entry);
  const canOperate = useEnvironmentScope(
    entry?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const kinds = useInboxKinds();
  const item = detail?.item;
  const thumb = useEntryThumb(entry, item, canOperate);
  const bot = entry ? page.bots.name(forkInboxBotKey(entry)) : gt`History`;
  if (entry && detail && item?.type === "user_input_request") {
    const { canTakeBack } = forkInboxClosing(item, { bot, fromHistory: true, m });
    const undo = () => {
      setUndoing(true);
      void inboxActions.takeBackAnswer(entry, item).finally(() => setUndoing(false));
    };
    return (
      <ClosedQuestion
        {...page}
        entry={entry}
        item={item}
        detail={detail}
        menus={thumb.menus}
        // A word says what this does where an arrow alone would not.
        {...(canTakeBack && Platform.OS === "ios"
          ? {
              actions: [],
              trailing: (
                <Toolbar.Button
                  label={gt`Undo`}
                  accessibilityLabel={gt`Undo`}
                  disabled={!canOperate || undoing}
                  separateBackground
                  onPress={undo}
                />
              ),
            }
          : {
              actions: canTakeBack
                ? [
                    {
                      icon: "arrow.uturn.backward",
                      accessibilityLabel: gt`Undo`,
                      disabled: !canOperate || undoing,
                      onPress: undo,
                    },
                  ]
                : [],
            })}
        version={JSON.stringify([id, canTakeBack, canOperate, undoing, thumb.version])}
      />
    );
  }
  if (entry && item?.type === "comma_draft" && item.forkSettledAs)
    return (
      <SettledDraft
        {...page}
        entry={entry}
        item={item}
        menus={thumb.menus}
        version={id + thumb.version}
      />
    );
  return (
    <InboxPageFrame
      bot={bot}
      kind={entry ? kinds(entry.category) : ""}
      title={entry?.title ?? ""}
      menus={thumb.menus}
      version={id + thumb.version}
      onBack={page.onBack}
      renderFloating={(bottom) => page.toast(bottom)}
      renderReply={
        entry
          ? (onHeight) => <InboxMessageReply entry={entry} bot={bot} onHeight={onHeight} />
          : undefined
      }
    >
      {entry && item?.type === "comma_draft" ? (
        <CommaDraftCard
          threadId={item.threadId}
          environmentId={entry.environmentId}
          projectedItem={projected(item)}
        />
      ) : pending || (entry && !detail) ? (
        <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
      ) : null}
    </InboxPageFrame>
  );
}
