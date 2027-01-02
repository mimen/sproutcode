import { useAtomValue } from "@effect/atom-react";
import { forkInboxUnsent, forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxBotKey,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxUpdateItem,
  forkInboxUpdateTalkId,
} from "@t3tools/client-runtime/state/fork-inbox-updates";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { forkInboxNewsLabel } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import { useGT, useMessages } from "gt-react-native";
import { createContext, type ReactNode, use, useLayoutEffect, useRef } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import ReanimatedSwipeable, {
  SwipeDirection,
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { RowPressable } from "../../components/ui/RowPressable";
import { cn } from "../../lib/cn";
import { type InboxBots, inboxSession, warmForkInboxItem } from "../../state/fork-inbox-list";
import { useEnvironmentScope } from "../../state/session";
import { InboxLine, InboxSource } from "./InboxRow";
import { InboxPickRow, startInboxSelection, useInboxPick } from "./InboxSelect";
import { InboxNews } from "./InboxTalk";
import {
  chooseInboxUpdate,
  type InboxUpdateChoice,
  useInboxUpdateChoices,
} from "./useInboxUpdateChoice";

/** Off while the list scrolls, when a sideways drift is not a swipe. */
export const InboxRowsSwipe = createContext(true);

const ACTION_WIDTH = 84;
/** How far Got it has to be pulled. It acts when the finger lets go. */
const GOT_IT_AT = 96;
const FAIL_OFFSET_Y: [number, number] = [-10, 10];

/** An update: whose it is, what happened, and when. Right is Got it, left is the rest. */
export function InboxUpdateRow(props: {
  readonly update: ForkInboxUpdateEntry;
  readonly bots: InboxBots;
  readonly when: string;
  /** Under the request it belongs to. */
  readonly beside: boolean;
  /** Its heading names the bot already. */
  readonly named: boolean;
  /** Its bot has it, or is about to. */
  readonly working?: boolean;
  readonly selected?: boolean;
  readonly backgroundColor: string;
  readonly onOpen: (id: string) => void;
  readonly onOpenThread: (update: ForkInboxUpdateEntry) => void;
  readonly onSwipeableWillOpen: (methods: SwipeableMethods) => void;
}) {
  const { update, bots, working = false } = props;
  const gt = useGT();
  const m = useMessages();
  const swipes = use(InboxRowsSwipe);
  const { fontScale } = useWindowDimensions();
  const choices = useInboxUpdateChoices(update);
  const canOperate = useEnvironmentScope(update.environmentId, AuthOrchestrationOperateScope);
  const swipeable = useRef<SwipeableMethods | null>(null);
  const id = forkInboxUpdateTalkId(update);
  const unsent = useAtomValue(
    inboxSession.stateAtom,
    (state) => state.errors.has(forkInboxUpdateId(update)) || forkInboxUnsent(state).has(id),
  );
  // The list gives this row to another update, which must not start half open.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the swipe keeps its place on the UI thread, out of React's reach
  useLayoutEffect(() => {
    swipeable.current?.reset();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each update the row is given
  }, [id]);

  const offered = canOperate && !working ? choices : [];
  const run = (action: string) => {
    swipeable.current?.close();
    if (action === "select") return startInboxSelection(forkInboxUpdateId(update));
    if (action === "open-thread") return props.onOpenThread(update);
    if (offered.some((choice) => choice.id === action))
      chooseInboxUpdate(update, action as InboxUpdateChoice);
  };
  const pick = useInboxPick(forkInboxUpdateId(update));
  const openThread = {
    id: "open-thread",
    title: gt`Show in chat`,
    image: "arrow.up.right",
  };
  const menu = (left: readonly (typeof choices)[number][]) => [
    ...(pick.canStart
      ? [
          {
            id: "select",
            title: gt({ context: "verb, pick several" })`Select`,
            image: "checkmark.circle",
          },
        ]
      : []),
    ...left.map(({ id, label, icon }) => ({ id, title: label, image: icon as string })),
    openThread,
  ];
  const key = forkInboxBotKey(update);
  const news = update.talk?.news;
  const mark = unsent ? gt`Not sent` : undefined;
  const spoken = [
    update.text,
    mark ?? (working ? gt`Waiting on agent` : props.when),
    forkInboxNewsLabel(news, m),
    bots.name(key),
  ]
    .filter(Boolean)
    .join(", ");
  const drawn = (icon: ReactNode) => (
    <>
      {props.beside ? (
        <View
          pointerEvents="none"
          className="absolute left-[29px] w-4 rounded-bl-lg border-b border-l border-foreground/20"
          // Down to the middle of the first line.
          style={{ top: -7, height: 14 + 12 * fontScale }}
        />
      ) : null}
      <View className={props.beside ? "pl-8" : undefined}>
        <InboxLine
          quiet={!news}
          icon={icon}
          title={update.text}
          end={
            mark ? (
              <AppText textRole="footnote" className="text-danger-foreground">
                {mark}
              </AppText>
            ) : working ? (
              <AppActivityIndicator size="small" colorClassName="accent-icon-muted" />
            ) : (
              <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
                {props.when}
              </AppText>
            )
          }
          source={
            props.named || props.beside ? undefined : <InboxSource source={key} bots={bots} />
          }
          below={news ? <InboxNews news={news} /> : undefined}
        />
      </View>
    </>
  );
  if (pick.picking)
    return (
      <InboxPickRow label={spoken} picked={pick.picked} onPress={pick.toggle}>
        {drawn}
      </InboxPickRow>
    );
  const line = (
    <Menu
      shouldOpenOnLongPress
      actions={menu(offered)}
      onPressAction={({ nativeEvent }) => run(nativeEvent.event)}
    >
      <RowPressable
        accessibilityRole="button"
        accessibilityState={{ selected: props.selected === true }}
        accessibilityLabel={spoken}
        accessibilityActions={offered.map(({ id, label }) => ({ name: id, label }))}
        onAccessibilityAction={({ nativeEvent }) => run(nativeEvent.actionName)}
        className={cn("active:bg-subtle", props.selected && "bg-primary/10")}
        onPressIn={() => warmForkInboxItem(forkInboxUpdateItem(update))}
        onPress={() => props.onOpen(id)}
      >
        {drawn(
          <SymbolView
            name="newspaper"
            size={18}
            weight="medium"
            tintColorClassName="accent-icon-muted"
          />,
        )}
      </RowPressable>
    </Menu>
  );
  const [gotIt, lower, ...rest] = offered;
  if (!gotIt || !lower) return line;
  const more = gt({ context: "button that opens the rest of the actions" })`More`;
  return (
    <ReanimatedSwipeable
      ref={swipeable}
      enabled={swipes}
      friction={1}
      overshootFriction={4}
      failOffsetY={FAIL_OFFSET_Y}
      dragOffsetFromLeft={12}
      dragOffsetFromRight={-12}
      leftThreshold={GOT_IT_AT}
      rightThreshold={ACTION_WIDTH * 0.7}
      enableTrackpadTwoFingerGesture
      containerStyle={{ backgroundColor: props.backgroundColor }}
      childrenContainerStyle={{ backgroundColor: props.backgroundColor }}
      onSwipeableWillOpen={(direction) => {
        // Named for where the finger went: right uncovers what is on the left.
        if (direction === SwipeDirection.RIGHT) run(gotIt.id);
        else if (swipeable.current) props.onSwipeableWillOpen(swipeable.current);
      }}
      renderLeftActions={() => (
        <View
          className="h-full items-center justify-center bg-primary"
          style={{ width: GOT_IT_AT }}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <SwipeLabel icon={gotIt.icon} label={gotIt.label} primary />
        </View>
      )}
      renderRightActions={() => (
        <View className="h-full flex-row">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={lower.label}
            className="h-full items-center justify-center bg-secondary active:opacity-70"
            style={{ width: ACTION_WIDTH }}
            onPress={() => run(lower.id)}
          >
            <SwipeLabel
              icon={lower.icon}
              label={gt({ context: "lower the priority, on a small button" })`Lower`}
            />
          </Pressable>
          <Menu
            accessible
            accessibilityRole="button"
            accessibilityLabel={more}
            actions={menu(rest)}
            onPressAction={({ nativeEvent }) => run(nativeEvent.event)}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={more}
              className="h-full items-center justify-center border-l border-border bg-secondary active:opacity-70"
              style={{ width: ACTION_WIDTH }}
            >
              <SwipeLabel icon="ellipsis" label={more} />
            </Pressable>
          </Menu>
        </View>
      )}
    >
      {line}
    </ReanimatedSwipeable>
  );
}

function SwipeLabel(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly primary?: boolean;
}): ReactNode {
  return (
    // As tall as a row of one line has room for.
    <View className="items-center px-1">
      <SymbolView
        name={props.icon}
        size={15}
        weight="medium"
        tintColorClassName={
          props.primary ? "accent-primary-foreground" : "accent-secondary-foreground"
        }
      />
      <AppText
        textRole="caption"
        numberOfLines={1}
        maxFontSizeMultiplier={1.1}
        className={cn(
          "text-center",
          props.primary ? "text-primary-foreground" : "text-secondary-foreground",
        )}
      >
        {props.label}
      </AppText>
    </View>
  );
}
