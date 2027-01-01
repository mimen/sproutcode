import { useAtomValue } from "@effect/atom-react";
import { useIsFocused } from "@react-navigation/native";
import {
  type ForkInboxExchange,
  forkInboxExchange,
  forkInboxLastExchange,
  forkInboxNoteLabel,
} from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  forkInboxBotKey,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  type ForkInboxPagePlace,
  forkInboxPagesAround,
} from "@t3tools/client-runtime/state/fork-inbox-phone-stream";
import {
  forkInboxUpdateItem,
  forkInboxUpdateTalkId,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT, useMessages } from "gt-react-native";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, useWindowDimensions, View } from "react-native";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { appAtomRegistry } from "../../state/atom-registry";
import {
  inboxActions,
  inboxMessageDraftKey,
  inboxReadingAtom,
  inboxSession,
  useForkInbox,
  useForkInboxUpdate,
  useInboxBots,
  warmForkInboxItem,
} from "../../state/fork-inbox-list";
import { useArrangedInbox } from "../../state/fork-inbox-view";
import { useEnvironmentScope } from "../../state/session";
import { clearComposerDraft, setComposerDraftText } from "../../state/use-composer-drafts";
import { QuestionMarkdown } from "../threads/ForkQuestionCard";
import { LARGE_TEXT } from "../threads/forkQuestionPlaces";
import { useInboxMoment } from "./InboxFacts";
import { InboxItemError } from "./InboxItemParts";
import { InboxPageFrame } from "./InboxPageFrame";
import { usePageColumnWidth } from "./InboxPageHeader";
import { InboxMessageReply } from "./InboxReplyBox";
import { InboxSwipe } from "./InboxSwipe";
import { InboxTalk } from "./InboxTalk";
import { InboxToast } from "./InboxToast";
import { InboxUpdateDetail } from "./InboxUpdateDetail";
import { useInboxNavigation } from "./useInboxNavigation";
import { useWorkspaceRoot } from "./useInboxQuestion";
import { useInboxSteps, useInboxTurn } from "./useInboxStep";
import {
  chooseInboxUpdate,
  type InboxUpdateChoice,
  useInboxUpdateChoices,
} from "./useInboxUpdateChoice";

/** The sides of a page, and as wide as it gets. */
const SIDES = 32;
const WIDEST = 720;
const TRAY_ROUND = 22;
/** How far the tray runs down behind the reply box, to where the box is at its full width. */
const TRAY_UNDER = 33;

/** Tells the list beside a page what is open, and which answered update to leave in its place. */
export function useInboxReading(id: string, update?: ForkInboxUpdateEntry) {
  const isFocused = useIsFocused();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the list beside a page is another screen, which only learns from here what this one shows
  useEffect(() => {
    if (!isFocused) return;
    const reading = { id, update };
    appAtomRegistry.set(inboxReadingAtom, reading);
    return () => {
      if (appAtomRegistry.get(inboxReadingAtom) === reading)
        appAtomRegistry.set(inboxReadingAtom, null);
    };
  }, [id, update, isFocused]);
}

/**
 * The update as it was opened, until something new is said of it. Opening it clears its news, and
 * it stays readable once it left the list by someone else's hand.
 */
function useOpenedUpdate(id: string, live: ForkInboxUpdateEntry | undefined) {
  const [opened, setOpened] = useState<{
    readonly id: string;
    readonly update: ForkInboxUpdateEntry;
  } | null>(null);
  const known = opened?.id === id ? opened.update : undefined;
  const isRead =
    known?.talk?.news !== undefined &&
    live?.id === known.id &&
    !live.talk?.news &&
    !live.talk?.waitingSince;
  if (live && live !== known && !isRead) setOpened({ id, update: live });
  return live && !isRead ? live : known;
}

/** News that asks nothing: read it, do one thing with it or ask about it, and the next one opens. */
export function InboxUpdateItem({ id }: { readonly id: string }) {
  const gt = useGT();
  const inbox = useForkInbox();
  const { navigation } = useInboxNavigation();
  const turnTo = useInboxTurn();
  const live = [...inbox.updates, ...inbox.deprioritized.updates].find(
    (update) => forkInboxUpdateTalkId(update) === id,
  );
  const update = useOpenedUpdate(id, live);
  useInboxReading(id, update);
  const [was, setWas] = useState<ForkInboxPagePlace | undefined>(undefined);
  const list = useArrangedInbox(inbox);
  const around = forkInboxPagesAround(list.inbox, list.placed, list.arranged, id, was);
  if (around.place.at !== was?.at || around.place.order !== was.order) setWas(around.place);
  const onBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate("Home"));
  const ahead = around.next;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- warms the query cache for the next item, which one tap opens
  useEffect(
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each item, not for each new object for it
    () => void (ahead?.item && warmForkInboxItem(ahead.item)),
    [ahead?.id],
  );
  if (!update)
    return (
      <InboxPageFrame
        bot={gt`Inbox`}
        kind=""
        title=""
        version={id}
        onBack={onBack}
        renderFloating={(bottom) => <InboxToast bottom={bottom} />}
      >
        {inbox.reach.pending ? (
          <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
        ) : (
          <AppText className="px-1 text-foreground-muted">{gt`This is no longer open.`}</AppText>
        )}
      </InboxPageFrame>
    );
  return (
    <InboxSwipe id={id} previous={around.previous} next={around.next} onOpen={turnTo}>
      <OpenUpdate
        key={id}
        update={update}
        news={live?.talk?.news}
        nowMs={inbox.nowMs}
        around={around}
        onBack={onBack}
        onClosed={() => {
          Keyboard.dismiss();
          if (around.next) turnTo(around.next, "answer");
          else onBack();
        }}
      />
    </InboxSwipe>
  );
}

function OpenUpdate(props: {
  readonly update: ForkInboxUpdateEntry;
  /** Its bot answered, and the server does not know yet that the user saw it. */
  readonly news: string | undefined;
  readonly nowMs: number;
  readonly around: Parameters<typeof useInboxSteps>[0];
  readonly onBack: () => void;
  readonly onClosed: () => void;
}) {
  const { update, news, nowMs, onClosed } = props;
  const gt = useGT();
  const moment = useInboxMoment(nowMs);
  const bots = useInboxBots();
  const { openThread } = useInboxNavigation();
  const steps = useInboxSteps(props.around);
  const choices = useInboxUpdateChoices();
  const { environmentId, threadId } = update;
  const threadRef = { environmentId, threadId };
  const { workspaceRoot } = useWorkspaceRoot(threadRef);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const width = Math.min(usePageColumnWidth(), WIDEST) - SIDES;
  const { data, loading } = useForkInboxUpdate(update);
  const [talkOpen, setTalkOpen] = useState(false);
  const about = forkInboxUpdateTalkId(update);
  const item = forkInboxUpdateItem(update);
  const entry = { ...item, botId: update.botId };
  const outgoing = useAtomValue(inboxSession.stateAtom, (state) => state.outgoing);

  // The headline and link are here at once. What was saved apart follows, and can be missing.
  const opened = data?.update;
  const content = opened?.id === update.id ? opened : null;
  const talked = opened?.talk ? { type: "update" as const, forkTalk: opened.talk } : null;
  const exchange = forkInboxExchange(
    talked,
    outgoing.filter((message) => message.about === about),
  );
  const working = exchange.workingSince !== null;
  const isAnswered =
    !working &&
    exchange.latest.some(({ from }) => from !== "user") &&
    exchange.latest.every((said) => said.outgoing === undefined);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the server that what its bot sent back is on screen, however it got there
  useEffect(() => {
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each time it comes back, not for each new object for it
    if (news && canOperate) void inboxActions.seen(item);
  }, [about, news, canOperate]);

  const key = forkInboxBotKey(update);
  const bot = bots.name(key);
  const draftKey = inboxMessageDraftKey(about);
  const choose = (choice: InboxUpdateChoice) => {
    chooseInboxUpdate(update, choice);
    onClosed();
  };
  const run = data?.talkRun;
  const talks = !isAnswered && forkInboxLastExchange(talked, exchange).length > 0;
  const markdown = (value: string) => (
    <QuestionMarkdown value={value} {...threadRef} workspaceRoot={workspaceRoot} />
  );
  return (
    <InboxPageFrame
      bot={bot}
      kind=""
      source={{
        name: bot,
        bot: bots.of(key),
        when: moment(update.at),
        onPress: () => openThread(threadRef),
      }}
      title={update.text}
      loading={loading}
      version={JSON.stringify([
        about,
        canOperate,
        working,
        props.around.previous?.id,
        props.around.next?.id,
      ])}
      onBack={props.onBack}
      menus={[
        {
          title: gt`More actions`,
          icon: "ellipsis",
          separateBackground: true,
          items: [
            steps,
            ...choices.map(({ id, icon, label }) => ({
              id,
              title: label,
              icon,
              disabled: !canOperate || working,
              onPress: () => choose(id),
            })),
            {
              id: "show-in-chat",
              title: gt`Show in chat`,
              icon: "arrow.up.right",
              onPress: () => openThread(threadRef),
            },
          ],
        },
      ]}
      talk={
        talks ? (
          <InboxTalk
            entry={entry}
            item={talked}
            exchange={exchange}
            run={run}
            bots={bots}
            nowMs={nowMs}
            open={talkOpen}
            onOpen={setTalkOpen}
            onEdit={(words) => setComposerDraftText(draftKey, words)}
          />
        ) : undefined
      }
      raised={talks && talkOpen}
      // Its bot has it, so there is nothing to do with it but wait or add to the question.
      tray={working ? undefined : <UpdateTray disabled={!canOperate} onChoose={choose} />}
      renderReply={(onHeight) => (
        <InboxMessageReply
          entry={item}
          bot={bot}
          placeholder={opened?.talk ? gt`Ask another question` : gt`Ask ${{ bot }} about this`}
          draftKey={draftKey}
          onHeight={onHeight}
          onSent={onClosed}
          talk={{
            onStop: run ? () => void inboxActions.stop(item, run) : undefined,
            say: (from, words, attachments) => {
              inboxActions.ask(update, words, { text: words, attachments });
              clearComposerDraft(from);
            },
          }}
        />
      )}
      renderFloating={(bottom) => <InboxToast bottom={bottom} />}
    >
      <View className="gap-4 px-1">
        {isAnswered ? (
          <Answered exchange={exchange} threadRef={threadRef} workspaceRoot={workspaceRoot} />
        ) : null}
        <InboxItemError entry={{ ...item, key: update.id }} />
        {content?.body ? markdown(content.body) : null}
        {content?.detail ? (
          <InboxUpdateDetail
            key={content.id}
            detail={content.detail}
            threadRef={threadRef}
            width={width - 8}
          />
        ) : null}
        {update.url ? <UpdateLink url={update.url} /> : null}
        {content?.earlier?.length ? (
          <View className="gap-4 border-t border-border pt-4">
            <AppText
              accessibilityRole="header"
              textRole="footnote"
              className="font-t3-medium text-foreground-muted"
            >
              {gt`Earlier`}
            </AppText>
            {content.earlier.map((past) => (
              <View key={past.id} className="gap-0.5">
                <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
                  {moment(past.at)}
                </AppText>
                <AppText textRole="body" className="font-t3-medium">
                  {past.text}
                </AppText>
                {past.body ? markdown(past.body) : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </InboxPageFrame>
  );
}

/** What the user asked and what came of it, over the update it is about. */
function Answered(props: {
  readonly exchange: ForkInboxExchange;
  readonly threadRef: ScopedThreadRef;
  readonly workspaceRoot: string | null;
}) {
  const m = useMessages();
  return (
    <View className="gap-1.5 border-b border-border pb-4">
      {props.exchange.latest.map((said) =>
        said.from === "user" ? (
          <AppText key={said.id} selectable textRole="body" className="text-foreground-muted">
            {said.text}
          </AppText>
        ) : said.from === "t3" ? (
          <AppText key={said.id} textRole="body">
            {forkInboxNoteLabel(said.note, m)}
          </AppText>
        ) : (
          <QuestionMarkdown
            key={said.id}
            scale={LARGE_TEXT}
            value={said.text}
            {...props.threadRef}
            workspaceRoot={props.workspaceRoot}
          />
        ),
      )}
    </View>
  );
}

function UpdateLink({ url }: { readonly url: string }) {
  const gt = useGT();
  const host = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={gt`Open ${{ host }}`}
      className="min-h-[44px] max-w-full flex-row items-center gap-1.5 self-start rounded-full border border-border bg-card px-4 active:opacity-60"
      onPress={() => void tryOpenExternalUrl(url, "external-link")}
    >
      <AppText textRole="body" numberOfLines={1} className="shrink">
        {gt`Open ${{ host }}`}
      </AppText>
      <SymbolView
        name="arrow.up.right"
        size={11}
        weight="medium"
        tintColorClassName="accent-foreground-muted"
      />
    </Pressable>
  );
}

/** The four buttons, in a tray the reply box stands on. */
function UpdateTray(props: {
  readonly disabled: boolean;
  readonly onChoose: (choice: InboxUpdateChoice) => void;
}) {
  const choices = useInboxUpdateChoices();
  // Names this large would cover a third of what they are about. The menu has them too.
  const large = useWindowDimensions().fontScale >= 1.5;
  return (
    <View
      className="mx-7 flex-row flex-wrap border border-b-0 border-border bg-card px-1.5 pt-1"
      style={{
        borderTopLeftRadius: TRAY_ROUND,
        borderTopRightRadius: TRAY_ROUND,
        marginBottom: -TRAY_UNDER,
        paddingBottom: TRAY_UNDER - 2,
      }}
    >
      {choices.map(({ id, icon, label }) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          // Left to itself, iOS reads the name of the symbol first.
          accessibilityLabel={label}
          disabled={props.disabled}
          className={cn(
            "min-h-[46px] flex-row items-center gap-2.5 rounded-xl px-3 active:bg-subtle",
            large ? "w-1/4 justify-center" : "w-1/2",
            props.disabled && "opacity-45",
          )}
          onPress={() => props.onChoose(id)}
        >
          <SymbolView
            name={icon}
            size={large ? 26 : 17}
            weight="medium"
            tintColorClassName={large ? "accent-foreground" : "accent-foreground-muted"}
          />
          {large ? null : (
            <AppText textRole="body" numberOfLines={2} className="shrink">
              {label}
            </AppText>
          )}
        </Pressable>
      ))}
    </View>
  );
}
