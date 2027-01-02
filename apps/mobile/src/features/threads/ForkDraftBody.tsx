// fork: comma-drafts. An open message draft, on the thread's composer and on its Inbox page: what was
// said before, and the message itself in a field with its own Send.
import { shouldSkipCommaConversation } from "@t3tools/client-runtime/state/fork-bots";
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import { msg, T, useGT, useMessages } from "gt-react-native";
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  type GestureResponderEvent,
  Keyboard,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";
import { InboxItemActionHint } from "../inbox/InboxItemAction";
import { CommaConversation } from "./CommaConversation";
import { DRAFT_FIELD, DraftFiles, DraftNotice } from "./CommaDraftWindow";
import { draftCardRoom } from "./forkAnswerCardLayout";
import { ForkTextFade } from "./ForkTextFade";
import { type CommaDraftItem, useOpenDraft } from "./useOpenDraft";

const LINE = 24;
/** The field's `pt-2.5` and `pb-1`. */
const FIELD_PADDING = 14;
const PROBED = 10;
const TEXT = "px-3 pb-1 pt-2.5";
/** The field's outline, and the room under it. */
const FIELD_FRAME = 12;

let isInField = false;
/** Puts the keyboard away if it is up for a field of a draft, and not for any other. */
export const leaveDraftField = () => {
  if (isInField) Keyboard.dismiss();
};
/** A drag that starts here scrolls or selects, so the card does not take it. */
const keepsDrag = (event: GestureResponderEvent) => event.stopPropagation();

/**
 * Whether the user writes in one of the draft's fields. The reply box is away for that long. With a
 * hardware keyboard nothing takes its room, so it stays.
 */
function useWriting(onWriting: ((isWriting: boolean) => void) | undefined) {
  const hasKeyboard = useKeyboardState((state) => state.isVisible);
  const [field, setField] = useState<string | null>(null);
  const [isLate, setLate] = useState(false);
  const [rests, setRests] = useState(0);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isWriting = field !== null && (hasKeyboard || !isLate);
  const tell = useEffectEvent((next: boolean) => onWriting?.(next));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a keyboard that is not on screen soon after the focus is not coming
  useEffect(() => {
    if (field === null) return;
    const timer = setTimeout(() => setLate(true), 700);
    return () => clearTimeout(timer);
  }, [field]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a field that goes with its card never reports a blur
  useEffect(() => () => void (isInField = false), []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a field that goes with its card never reports a blur
  useEffect(() => {
    if (!isWriting) return;
    tell(true);
    return () => {
      setRests((count) => count + 1);
      tell(false);
    };
  }, [isWriting]);
  return {
    isWriting,
    /** How often the user stopped writing. */
    rests,
    /** For a field with this name. Going from one to the next is one stretch of writing. */
    watch: (name: string) => ({
      onFocus: () => {
        isInField = true;
        clearTimeout(leaving.current);
        setLate(false);
        setField(name);
      },
      onBlur: () => {
        isInField = false;
        clearTimeout(leaving.current);
        leaving.current = setTimeout(() => setField((now) => (now === name ? null : now)), 50);
      },
    }),
  };
}

/** What a page does for a field on it, since it scrolls and has a reply box of its own. */
interface DraftPageField {
  readonly start: () => void;
  readonly stop: () => void;
  readonly reveal: () => void;
  /** Stays above the keyboard. */
  readonly actions: RefObject<ComponentRef<typeof View> | null>;
}

export function ForkDraftBody(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  readonly disabled: boolean;
  readonly lead: ForkItemLead;
  readonly error: string | null;
  /** What was said about it, and why it is written. It makes room for what is written. */
  readonly about?: ReactNode;
  /** What the card has for it now. Null on a page, which scrolls. */
  readonly maxHeight: number | null;
  readonly page?: DraftPageField | undefined;
  /** Nobody can tell whether it went out, so no press sends it until the user says it did not. */
  readonly onRelease?: (() => void) | undefined;
  readonly onSend: (action: ForkCommaDraftAction) => void;
  /** Left out where the page's own bar has it. */
  readonly onDiscard?: (() => void) | undefined;
  readonly onWriting?: (isWriting: boolean) => void;
  /** Brings back the reply box, which is away while the user writes here. */
  readonly onShowReply?: () => void;
}) {
  const { item, disabled, lead, page, maxHeight } = props;
  const gt = useGT();
  const m = useMessages();
  const { colors } = useControlTheme();
  const draft = useOpenDraft(props);
  const { isWriting, rests, watch: watchField } = useWriting(props.onWriting);
  const { fontScale } = useWindowDimensions();
  const [sizes, setSizes] = useState({
    /** Lines as the field draws them. One alone is rounded, which several in a field would miss. */
    probe: LINE * fontScale * PROBED + FIELD_PADDING,
    text: 0,
    buttons: 0,
    header: 0,
    notices: 0,
    note: 0,
    newest: 0,
    /** All of the message, also what is out of sight. */
    content: 0,
  });
  const keep = (part: keyof typeof sizes, height: number) =>
    setSizes((now) => (Math.abs(now[part] - height) < 0.5 ? now : { ...now, [part]: height }));
  const measure =
    (part: keyof typeof sizes) =>
    ({ nativeEvent }: LayoutChangeEvent) =>
      keep(part, nativeEvent.layout.height);
  const line = (sizes.probe - FIELD_PADDING) / PROBED;
  const isLarge = fontScale > 1.4;
  const [ccExpanded, setCcExpanded] = useState(false);
  const [isSubjectOpen, setSubjectOpen] = useState(false);
  const isReplying = !page && !isWriting && lead === "off";
  const hasNote = Boolean(props.about) && !isWriting && !isReplying;
  const room =
    maxHeight === null
      ? null
      : draftCardRoom({
          card: maxHeight,
          fixed: sizes.header + sizes.notices + sizes.buttons + FIELD_FRAME,
          line,
          padding: FIELD_PADDING,
          // An email is read on its own, so it gets more of the screen than a reply to a chat.
          most: draft.isEmail && isWriting ? 8 : 5,
          field: sizes.text,
          newest: sizes.newest,
          note: hasNote ? sizes.note : 0,
        });
  const showsNote = room === null || room.showsNote;
  /** One reading of the message: what it says, in a field that starts at the top. */
  const reading = `${rests} ${fontScale}\n${draft.text}`;
  const [readToEnd, setReadToEnd] = useState<string | null>(null);
  const hasMore =
    room !== null && !isWriting && sizes.content > room.fieldMax + 2 && readToEnd !== reading;
  const watch = (name: string) => {
    const own = watchField(name);
    return {
      onFocus: () => {
        own.onFocus();
        page?.start();
      },
      onBlur: () => {
        own.onBlur();
        page?.stop();
      },
    };
  };
  const address = (name: "toText" | "ccText", label: string, end?: ReactNode) => (
    <DraftRow label={label} end={end}>
      <AppTextInput
        accessibilityLabel={label}
        value={draft[name]}
        placeholder={name === "toText" ? gt`name@example.com` : gt`Optional`}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        multiline
        submitBehavior="blurAndSubmit"
        editable={!disabled}
        onChangeText={(next) => draft.change({ [name]: next.replace(/\s*\n\s*/g, ", ") })}
        className={cn(DRAFT_FIELD, "py-1")}
        {...watch(name)}
      />
    </DraftRow>
  );
  const subjectField = watch("subject");
  const subject = {
    ...subjectField,
    onBlur: () => {
      subjectField.onBlur();
      setSubjectOpen(false);
    },
  };
  const showsCc = ccExpanded || draft.ccText.trim() !== "";
  return (
    <View className="shrink">
      {/* Lines of the field, out of sight, since no style says how tall the system draws them. */}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute inset-x-2.5 top-0 opacity-0"
      >
        <AppTextInput
          key={fontScale}
          value={"A\n".repeat(PROBED - 1) + "A"}
          multiline
          editable={false}
          className={cn(DRAFT_FIELD, TEXT)}
          onLayout={measure("probe")}
        />
      </View>
      {hasNote ? (
        <View
          // Out of sight it is still measured, for when there is room.
          pointerEvents={showsNote ? "auto" : "none"}
          accessibilityElementsHidden={!showsNote}
          importantForAccessibility={showsNote ? "auto" : "no-hide-descendants"}
          className={cn("pb-2", !showsNote && "absolute inset-x-0 top-0 opacity-0")}
          onLayout={measure("note")}
        >
          {props.about}
        </View>
      ) : null}
      <ScrollView
        className="shrink"
        style={{ flexGrow: 0 }}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        onTouchStart={keepsDrag}
        onContentSizeChange={(_width, height) => keep("header", height)}
      >
        {draft.isEmail || item.subject !== undefined ? (
          <View className="px-4 pb-1">
            {item.fromAccount ? (
              <DraftRow label={gt({ context: "email sender account" })`From`}>
                <AppText numberOfLines={1} className="py-1 text-foreground-muted">
                  {item.fromAccount}
                </AppText>
              </DraftRow>
            ) : null}
            {draft.isEmail
              ? address(
                  "toText",
                  gt({ context: "who a message goes to" })`To`,
                  showsCc || disabled ? null : (
                    <Pressable
                      accessibilityRole="button"
                      hitSlop={8}
                      className="min-h-[36px] justify-center px-1 active:opacity-60"
                      onPress={() => setCcExpanded(true)}
                    >
                      <AppText textRole="footnote" className="font-t3-medium text-foreground-muted">
                        <T>+ Cc</T>
                      </AppText>
                    </Pressable>
                  ),
                )
              : null}
            {draft.isEmail && showsCc
              ? address("ccText", gt({ context: "email carbon copy recipients" })`Cc`)
              : null}
            {item.subject !== undefined ? (
              <DraftRow label={gt`Subject`}>
                {isLarge && !page && !isSubjectOpen ? (
                  // A field would show some part of a long one. This shows how it starts.
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={gt`Subject` + ", " + draft.subject}
                    accessibilityHint={gt`Edits the subject`}
                    disabled={disabled}
                    className="py-1"
                    onPress={() => setSubjectOpen(true)}
                  >
                    <AppText numberOfLines={2} className="font-t3-medium text-foreground">
                      {draft.subject}
                    </AppText>
                  </Pressable>
                ) : (
                  <AppTextInput
                    accessibilityLabel={gt`Subject`}
                    value={draft.subject}
                    // It wraps like text, but a subject is one line.
                    multiline
                    submitBehavior="blurAndSubmit"
                    editable={!disabled}
                    onChangeText={(next) =>
                      draft.change({ subject: next.replace(/\s*\n\s*/g, " ") })
                    }
                    className={cn(DRAFT_FIELD, "py-1 font-t3-medium")}
                    // Two whole lines of it, where large text would leave none for the message.
                    style={isLarge && !page ? { maxHeight: Math.ceil(2 * line + 8) } : undefined}
                    autoFocus={isSubjectOpen}
                    {...subject}
                  />
                )}
              </DraftRow>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
      {draft.failed || shouldSkipCommaConversation(item) ? null : (
        <View className="shrink" onTouchStart={keepsDrag}>
          <CommaConversation
            environmentId={props.environmentId}
            item={item}
            isOnPage={!!page}
            onNeeds={(height) => keep("newest", height)}
            {...(room === null ? {} : { room: room.conversation })}
          />
        </View>
      )}
      <View onLayout={measure("notices")}>
        {draft.isBehind ? (
          <View className="items-start gap-2 px-4 pb-2">
            <AppText textRole="footnote" className="text-foreground-muted">
              <T>This message changed while you were editing. You see your own text.</T>
            </AppText>
            <Button
              size="compact"
              tone="secondary"
              label={gt`Use the new version`}
              onPress={draft.undo}
            />
          </View>
        ) : null}
        {draft.notices.map(({ text, urgent }) => (
          <DraftNotice key={text} urgent={urgent}>
            {text}
          </DraftNotice>
        ))}
        {props.error ? <DraftNotice urgent>{props.error}</DraftNotice> : null}
      </View>
      <View
        testID="fork-draft-field"
        className={cn(
          "mx-2.5 mb-2.5 rounded-2xl border bg-card",
          isWriting ? "border-primary" : "border-foreground/25",
        )}
      >
        <AppTextInput
          // Going away, a caret far down leaves the field scrolled. A new one starts at the top.
          key={page ? "text" : `${rests} ${fontScale}`}
          testID="fork-draft-text"
          accessibilityLabel={m(
            msg`Message to ${{ name: item.recipientName || item.recipientAddress }}`,
          )}
          value={draft.text}
          multiline
          editable={!disabled}
          onChangeText={(text) => draft.change({ text })}
          className={cn(DRAFT_FIELD, TEXT)}
          style={{ maxHeight: room?.fieldMax }}
          onLayout={measure("text")}
          onTouchStart={keepsDrag}
          onContentSizeChange={page?.reveal}
          onScroll={({ nativeEvent }) => {
            if (room === null) return;
            const left = sizes.content - room.fieldMax - nativeEvent.contentOffset.y;
            setReadToEnd(left < 4 ? reading : null);
          }}
          {...watch("text")}
        />
        {page ? null : (
          // All of the message, out of sight. iOS only says how tall a field's text is while it lays the
          // field out, which is before it knows.
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            className="absolute inset-x-0 top-0 opacity-0"
          >
            <AppTextInput
              key={fontScale}
              value={draft.text}
              multiline
              editable={false}
              className={cn(DRAFT_FIELD, TEXT)}
              onLayout={measure("content")}
            />
          </View>
        )}
        {hasMore ? (
          // Nobody should send what they have not read to the end.
          <ForkTextFade
            testID="fork-draft-more"
            color={colors["--color-card"]}
            height={Math.round(line + 4)}
            bottom={sizes.buttons}
          />
        ) : null}
        <View onLayout={measure("buttons")}>
          {item.attachments.length > 0 ? (
            <View className="px-3 pt-1">
              <DraftFiles names={item.attachments} />
            </View>
          ) : null}
          <View
            ref={page?.actions}
            collapsable={false}
            className="flex-row flex-wrap items-center justify-end gap-1 p-1.5"
          >
            {isWriting ? (
              <IconButton
                icon={{ ios: "keyboard.chevron.compact.down", android: "keyboard_hide" }}
                label={gt`Hide keyboard`}
                onPress={() => Keyboard.dismiss()}
              />
            ) : null}
            {draft.isEdited && !draft.isBehind ? (
              <IconButton
                icon="arrow.uturn.backward"
                label={gt`Undo edits`}
                disabled={disabled}
                onPress={draft.undo}
              />
            ) : null}
            <View className="flex-1" />
            {props.onDiscard ? (
              <IconButton
                icon="trash"
                label={gt`Discard`}
                disabled={disabled}
                onPress={props.onDiscard}
              />
            ) : null}
            {props.onRelease ? (
              // In place of Send, so that no second press can send it twice.
              <>
                <AppText textRole="footnote" className="px-1 text-danger-foreground">
                  {gt`Not confirmed`}
                </AppText>
                <Button
                  tone="secondary"
                  label={gt`It was not sent`}
                  disabled={disabled}
                  onPress={props.onRelease}
                />
              </>
            ) : (
              <Button
                icon="paperplane"
                tone={lead === "filled" ? "primary" : "secondary"}
                label={draft.failed ? gt`Try again` : gt`Send`}
                accessibilityLabel={
                  draft.sendTarget ? gt`Send to ${{ name: draft.sendTarget }}` : gt`Send`
                }
                disabled={!draft.canSend}
                onPress={() => {
                  if (draft.canSend) props.onSend(draft.action());
                }}
              />
            )}
          </View>
          {lead !== "off" ? null : isWriting && props.onShowReply ? (
            <Pressable
              accessibilityRole="button"
              accessibilityHint={gt`Goes to your reply`}
              className="min-h-[36px] items-center justify-center px-3 pb-2 active:opacity-60"
              onPress={props.onShowReply}
            >
              <AppText textRole="footnote" className="text-center text-foreground">
                {gt`Your reply to the agent isn't sent yet`}
              </AppText>
            </Pressable>
          ) : (
            <View className="px-3 pb-2">
              <InboxItemActionHint lead={lead} />
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

function IconButton(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly disabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled === true }}
      disabled={props.disabled}
      className="size-[44px] items-center justify-center active:opacity-60"
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={18}
        weight="medium"
        tintColorClassName="accent-foreground-muted"
      />
    </Pressable>
  );
}

function DraftRow(props: {
  readonly label: string;
  readonly end?: ReactNode;
  readonly children: ReactNode;
}) {
  // Beside a large label there is no room for what it names.
  const isStacked = useWindowDimensions().fontScale > 1.4;
  return (
    <View className="flex-row items-start gap-3">
      <View className={cn("min-w-0 flex-1", !isStacked && "flex-row items-start gap-3")}>
        <AppText
          textRole="footnote"
          className={cn("text-foreground-muted", !isStacked && "w-16 py-1.5")}
        >
          {props.label}
        </AppText>
        <View className={cn("min-w-0", !isStacked && "flex-1")}>{props.children}</View>
      </View>
      {props.end}
    </View>
  );
}
