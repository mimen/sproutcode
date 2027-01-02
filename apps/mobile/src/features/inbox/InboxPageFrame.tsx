import { useAtomValue } from "@effect/atom-react";
import type { ReactNode, RefObject } from "react";
import { createContext, useEffect, useMemo, useRef, useState } from "react";
import {
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";
import {
  KeyboardStickyView,
  useKeyboardState,
  useReanimatedKeyboardAnimation,
} from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import { useComposerBottomInset } from "../../components/ComposerSurface";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import type { AppBarAction, AppBarMenu } from "../../components/ui/AppBar.types";
import { AppText } from "../../components/ui/AppText";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { ScreenHeaderButton } from "../../components/ui/ScreenHeaderButton";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { NativeStackScreenOptions } from "../../native/StackHeader";
import { appAtomRegistry } from "../../state/atom-registry";
import { PageScroller } from "../../state/fork-card-typing";
import { inboxNoticeAtom, inboxSession } from "../../state/fork-inbox-list";
import { InboxPageHeader, type InboxPageSource, usePageColumnWidth } from "./InboxPageHeader";
import { InboxSwipeArea, InboxSwipedPage } from "./InboxSwipe";
import { inboxSettlingAtom } from "./useInboxStep";

/** UIKit fills the right of the bar from the screen edge inward, so the menu has to come first. */
const fromEdge = Platform.OS === "ios";

/** How much of the page's lower edge the reply box covers, for content that ends just above it. */
export const InboxCovered = createContext(0);
/** How much of its content the page shows between its bar and the reply box, once that is laid out. */
export const InboxRoom = createContext<number | null>(null);

const TOP = 8;
const WIDEST = 720;
/** The box has less room at its sides than the page, and has to end where the text does. */
const BOX_WIDEST = WIDEST - 16;
/** Longer than most reads take, so a page is drawn once instead of in two steps. */
const LOADING_MS = 400;
/** Longer than the keyboard takes to leave. */
const FIELD_LEFT_MS = 500;
/** The Undo line and the room around it. */
const UNDO_ROOM = 84;

/** What is known already, for when the rest takes long or the machine is out of reach. */
function StillLoading({ children }: { readonly children: ReactNode }) {
  const [late, setLate] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a spinner that would only flash is left out
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LOADING_MS);
    return () => clearTimeout(timer);
  }, []);
  return late ? (
    <>
      {children}
      <AppActivityIndicator className="my-4" colorClassName="accent-icon" />
    </>
  ) : null;
}

/**
 * The page every entry shares: whose it is, what can be done with it, what it is about. The reply
 * box stays at the bottom, and a short item sits right above it, with the room left over on top.
 */
export function InboxPageFrame({
  scrollRef,
  ...props
}: {
  readonly bot: string;
  readonly kind: string;
  /** Replaces both words in the bar with its bot and the date. */
  readonly source?: InboxPageSource | undefined;
  readonly title?: string;
  /** What it says is still being read, and for a moment nothing is drawn, so that nothing moves. */
  readonly loading?: boolean;
  readonly facts?: ReactNode;
  readonly actions?: readonly AppBarAction[];
  readonly menus?: readonly AppBarMenu[];
  readonly trailing?: ReactNode;
  /** Names what the bar offers, so its native items follow. */
  readonly version: string;
  readonly onBack: () => void;
  readonly children: ReactNode;
  /** `room` is what the page leaves free for it, once it is laid out. */
  readonly renderReply?:
    | ((onHeight: (height: number) => void, room: number | null) => ReactNode)
    | undefined;
  /** Where the entry stands with its bot, on the reply box. */
  readonly talk?: ReactNode;
  /** What to do with it besides writing, on top of the reply box. The keyboard takes its place. */
  readonly tray?: ReactNode;
  /** Stays above the reply box while the page scrolls under it. */
  readonly pinned?: ReactNode;
  /** `bottom` is the place of the line with Undo, `foot` is right above the reply box. */
  readonly renderFloating?: ((bottom: number, foot: number) => ReactNode) | undefined;
  readonly scrollRef?: RefObject<ScrollViewInstance | null>;
  readonly onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}) {
  const [replyHeight, setReplyHeight] = useState(0);
  const [pinnedHeight, setPinnedHeight] = useState(0);
  const composerBottomInset = useComposerBottomInset();
  const [talkHeight, setTalkHeight] = useState(0);
  const [trayHeight, setTrayHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [pageHeight, setPageHeight] = useState(useWindowDimensions().height);
  const columnWidth = usePageColumnWidth();
  /** What keeps the reply box over the column of the page, where the page is wider than that. */
  const side = Math.max(0, (columnWidth - BOX_WIDEST) / 2);
  const settling = useAtomValue(inboxSettlingAtom);
  const typing = useKeyboardState((state) => state.isVisible);
  const [fieldFocused, setFieldFocused] = useState(false);
  const [wasTyping, setWasTyping] = useState(typing);
  if (typing !== wasTyping) {
    setWasTyping(typing);
    // A field that leaves the page while it is focused never says that it lost the focus.
    if (!typing) setFieldFocused(false);
  }
  /** The keyboard is for a field on the page, such as the text of a draft. The reply box gives way. */
  const inField = typing && fieldFocused;
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onFieldFocus = () => {
    clearTimeout(leaving.current);
    setFieldFocused(true);
  };
  /** By then the keyboard is gone, or it is the reply box's. Any sooner, the page would jump. */
  const onFieldBlur = () => {
    clearTimeout(leaving.current);
    leaving.current = setTimeout(() => setFieldFocused(false), FIELD_LEFT_MS);
  };
  const keyboard = useReanimatedKeyboardAnimation();
  const tray = props.tray ? trayHeight : 0;
  const covered =
    replyHeight + tray + (props.pinned ? pinnedHeight : 0) + (props.talk ? talkHeight : 0);
  const bar = useBarOverlap();
  const room = pageHeight - bar;
  /** What a short item leaves free above it, which is how far the keyboard can push it up. */
  const free = props.source ? Math.max(0, room - covered - contentHeight) : 0;
  // UIKit brings a focused field into view by itself.
  const spare = fieldFocused ? 0 : free;
  const pushed = useAnimatedStyle(() => {
    const lift = -keyboard.height.get() - composerBottomInset * keyboard.progress.get();
    return { transform: [{ translateY: -Math.min(spare, Math.max(0, lift - tray)) }] };
  });
  const trayStyle = useAnimatedStyle(() => ({ opacity: 1 - keyboard.progress.get() }));
  const { source } = props;
  // It opened under the Undo of the last item. That line keeps to the top, with room made for it,
  // however tall this item turns out: it must not move while a finger is on its way.
  const [underLine] = useState(
    () =>
      source !== undefined &&
      (appAtomRegistry.get(inboxSession.stateAtom).pending.length > 0 ||
        appAtomRegistry.get(inboxNoticeAtom) !== null),
  );
  const foot = covered + 12;
  // A short item ends where the line would lie, so there it takes the free room at the top.
  const onTop = underLine || (!props.loading && free > UNDO_ROOM);
  const renderHeader = () =>
    source ? <InboxPageHeader source={source} columnWidth={columnWidth} /> : null;
  const ownRef = useRef<ScrollViewInstance>(null);
  const pageRef = scrollRef ?? ownRef;
  const offset = useRef(0);
  const contentTop = useRef(0);
  const scroller = useMemo(
    () => ({
      covered: inField ? 0 : covered,
      scroll: (by: number, animated = true) =>
        pageRef.current?.scrollTo({ y: offset.current + by, animated }),
      topOf: (y: number) => contentTop.current + y - offset.current,
    }),
    [covered, inField, pageRef],
  );
  const heading =
    props.title === undefined ? null : (
      <View className="gap-1 px-1 pb-3.5">
        <AppText accessibilityRole="header" textRole="title" className="font-t3-medium">
          {props.title}
        </AppText>
        {props.facts}
      </View>
    );
  return (
    <>
      <AppBar
        title={props.bot}
        {...(source ? { titleContent: renderHeader() } : { subtitle: props.kind })}
        optionsVersion={props.version}
        onBack={props.onBack}
        {...(props.actions && !fromEdge ? { actions: props.actions } : {})}
        {...(props.menus ? { menus: props.menus } : {})}
        trailing={
          props.actions?.length && fromEdge
            ? [...props.actions]
                .reverse()
                .map(({ loading: _loading, icon, ...action }) => (
                  <ScreenHeaderButton
                    key={action.accessibilityLabel}
                    {...action}
                    icon={typeof icon === "string" ? icon : icon.ios}
                  />
                ))
            : props.trailing
        }
      />
      {fromEdge ? (
        <NativeStackScreenOptions
          optionsVersion={[source?.name, source?.when, source?.bot?.icon, columnWidth]}
          options={{
            headerTitle: source ? renderHeader : undefined,
          }}
        />
      ) : null}
      <ScreenContent>
        <InboxSwipedPage settling={settling}>
          <InboxSwipeArea>
            <NativeScrollView
              ref={pageRef}
              className="flex-1 bg-screen"
              // The bar's room is part of the content. As an inset of UIKit's, React Native loses it
              // whenever the keyboard moves, and the page stays that much too high.
              contentInsetAdjustmentBehavior="never"
              scrollIndicatorInsets={{ top: bar }}
              automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              onScroll={(event) => {
                offset.current = event.nativeEvent.contentOffset.y;
                props.onScroll?.(event);
              }}
              scrollEventThrottle={32}
              onLayout={({ nativeEvent }: LayoutChangeEvent) =>
                setPageHeight(nativeEvent.layout.height)
              }
              contentContainerStyle={{
                // A page that is not about one item, such as Today, reads from the top.
                ...(source ? { minHeight: pageHeight, justifyContent: "flex-end" } : {}),
                width: "100%",
                maxWidth: WIDEST,
                alignSelf: "center",
                paddingHorizontal: 16,
                paddingTop: underLine ? bar + UNDO_ROOM : bar,
                paddingBottom: covered,
              }}
            >
              <Animated.View
                style={[{ paddingTop: TOP, paddingBottom: props.pinned ? 0 : 20 }, pushed]}
                onFocus={onFieldFocus}
                onBlur={onFieldBlur}
                onLayout={({ nativeEvent: { layout } }: LayoutChangeEvent) => {
                  contentTop.current = layout.y;
                  setContentHeight(layout.height);
                }}
              >
                {props.loading ? (
                  <StillLoading>{heading}</StillLoading>
                ) : (
                  <>
                    {heading}
                    <InboxCovered value={covered}>
                      <InboxRoom
                        value={
                          replyHeight > 0 ? room - covered - (underLine ? UNDO_ROOM : 0) : null
                        }
                      >
                        <PageScroller value={scroller}>{props.children}</PageScroller>
                      </InboxRoom>
                    </InboxCovered>
                  </>
                )}
              </Animated.View>
            </NativeScrollView>
          </InboxSwipeArea>
          <KeyboardStickyView
            pointerEvents="box-none"
            style={{ position: "absolute", bottom: 0, left: 0, right: 0, top: 0 }}
            offset={{ closed: 0, opened: composerBottomInset }}
          >
            <View
              pointerEvents={inField ? "none" : "box-none"}
              accessibilityElementsHidden={inField}
              importantForAccessibility={inField ? "no-hide-descendants" : "auto"}
              // A pinned row is where the page ends, so nothing shows through under it.
              className={props.pinned ? "bg-screen" : undefined}
              // Centered by its sides: an absolute view with both of them set ignores its alignment.
              style={{
                // Hidden and not taken out, so its height and the words in it stay.
                opacity: inField ? 0 : 1,
                position: "absolute",
                bottom: 0,
                left: side,
                right: side,
              }}
            >
              {props.pinned ? (
                <View
                  // It is the foot of a card on the page, so it keeps the card's width.
                  style={{ paddingHorizontal: side > 0 ? 8 : 16 }}
                  onLayout={({ nativeEvent }: LayoutChangeEvent) =>
                    setPinnedHeight(nativeEvent.layout.height)
                  }
                >
                  {props.pinned}
                </View>
              ) : null}
              {props.talk ? (
                <View
                  onLayout={({ nativeEvent }: LayoutChangeEvent) =>
                    setTalkHeight(nativeEvent.layout.height)
                  }
                >
                  {props.talk}
                </View>
              ) : null}
              {props.tray ? (
                <Animated.View
                  style={trayStyle}
                  pointerEvents={typing ? "none" : "box-none"}
                  accessibilityElementsHidden={typing}
                  importantForAccessibility={typing ? "no-hide-descendants" : "auto"}
                  onLayout={({ nativeEvent }: LayoutChangeEvent) =>
                    setTrayHeight(nativeEvent.layout.height)
                  }
                >
                  {props.tray}
                </Animated.View>
              ) : null}
              {props.renderReply?.(
                setReplyHeight,
                contentHeight > 0 ? room - contentHeight - covered + replyHeight : null,
              )}
            </View>
          </KeyboardStickyView>
        </InboxSwipedPage>
        {props.renderFloating?.(onTop ? room - UNDO_ROOM : foot, foot)}
      </ScreenContent>
    </>
  );
}
