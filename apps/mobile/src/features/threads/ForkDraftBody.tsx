// fork: comma-drafts. A message draft on the thread's composer: who it goes to, what was said before,
// and the message itself in a field with its own Send.
import {
  emailDraftLinkInfo,
  shouldSkipCommaConversation,
} from "@t3tools/client-runtime/state/fork-bots";
import { draftRecipient, isPerson } from "@t3tools/client-runtime/state/fork-draft-people";
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkCommaDraftAction } from "@t3tools/contracts/forkCommaDrafts";
import { msg, T, useGT, useMessages } from "gt-react-native";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { Keyboard, Linking, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { InboxItemActionHint } from "../inbox/InboxItemAction";
import { CommaConversation } from "./CommaConversation";
import { DRAFT_FIELD, DraftFiles, DraftNotice, Face } from "./CommaDraftWindow";
import { CommaServiceIcon } from "./CommaServiceIcon";
import { type CommaDraftItem, useOpenDraft } from "./useOpenDraft";

const LINE = 24;

/**
 * Whether the user writes in one of the draft's fields. The reply box is away for that long. With a
 * hardware keyboard nothing takes its room, so it stays.
 */
function useWriting(onWriting: (isWriting: boolean) => void) {
  const hasKeyboard = useKeyboardState((state) => state.isVisible);
  const [field, setField] = useState<string | null>(null);
  const [isLate, setLate] = useState(false);
  const isWriting = field !== null && (hasKeyboard || !isLate);
  const tell = useEffectEvent(onWriting);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a keyboard that is not on screen soon after the focus is not coming
  useEffect(() => {
    if (field === null) return;
    const timer = setTimeout(() => setLate(true), 700);
    return () => clearTimeout(timer);
  }, [field]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a field that goes with its card never reports a blur
  useEffect(() => {
    if (!isWriting) return;
    tell(true);
    return () => tell(false);
  }, [isWriting]);
  return {
    isWriting,
    /** For a field with this name. Going from one to the next is one stretch of writing. */
    watch: (name: string) => ({
      onFocus: () => {
        setLate(false);
        setField(name);
      },
      onBlur: () => setTimeout(() => setField((now) => (now === name ? null : now)), 50),
    }),
  };
}

export function ForkDraftBody(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
  readonly disabled: boolean;
  readonly lead: ForkItemLead;
  readonly error: string | null;
  /** What was said about it, and why it is written. It makes room for what is written. */
  readonly about: ReactNode;
  /** With the keyboard down. */
  readonly maxHeight: number;
  readonly onAction: (action: ForkCommaDraftAction | "discard") => void;
  readonly onWriting: (isWriting: boolean) => void;
}) {
  const { item, disabled, lead } = props;
  const gt = useGT();
  const m = useMessages();
  const draft = useOpenDraft(props);
  const { isWriting, watch } = useWriting(props.onWriting);
  const { height, fontScale } = useWindowDimensions();
  const keyboard = useKeyboardState((state) => state.height);
  const isReplying = !isWriting && lead === "off";
  // An email is read on its own, so it gets more of the screen than a reply to a chat.
  const fieldHeight = isWriting
    ? (height - keyboard) * (draft.isEmail ? 0.34 : 0.24)
    : Math.min(LINE * fontScale * 5, props.maxHeight * 0.4);
  const address = (name: "toText" | "ccText", label: string) => (
    <DraftRow label={label}>
      <AppTextInput
        accessibilityLabel={label}
        value={draft[name]}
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
  return (
    <View className="shrink">
      {draft.isEmail ? null : <DraftTo item={item} />}
      <ScrollView
        className="shrink"
        style={{ flexGrow: 0 }}
        alwaysBounceVertical={false}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-2"
      >
        {isWriting || isReplying ? null : props.about}
        {draft.isEmail ? (
          <View className="px-4">
            {item.fromAccount ? (
              <DraftRow label={gt({ context: "email sender account" })`From`}>
                <AppText numberOfLines={1} className="py-1 text-foreground-muted">
                  {item.fromAccount}
                </AppText>
              </DraftRow>
            ) : null}
            {address("toText", gt({ context: "who a message goes to" })`To`)}
            {draft.ccText
              ? address("ccText", gt({ context: "email carbon copy recipients" })`Cc`)
              : null}
            <DraftRow label={gt`Subject`}>
              <AppTextInput
                accessibilityLabel={gt`Subject`}
                value={draft.subject}
                multiline
                submitBehavior="blurAndSubmit"
                editable={!disabled}
                onChangeText={(next) => draft.change({ subject: next.replace(/\s*\n\s*/g, " ") })}
                className={cn(DRAFT_FIELD, "py-1 font-t3-medium")}
                {...watch("subject")}
              />
            </DraftRow>
          </View>
        ) : null}
      </ScrollView>
      {draft.failed || shouldSkipCommaConversation(item) ? null : (
        <CommaConversation environmentId={props.environmentId} item={item} onComposer />
      )}
      {draft.isBehind ? (
        <View className="px-4 pb-2">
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
      <View
        testID="fork-draft-field"
        className={cn(
          "mx-2.5 mb-2.5 rounded-2xl border bg-card",
          isWriting ? "border-primary" : "border-border",
        )}
      >
        <AppTextInput
          testID="fork-draft-text"
          accessibilityLabel={m(
            msg`Message to ${{ name: item.recipientName || item.recipientAddress }}`,
          )}
          value={draft.text}
          multiline
          editable={!disabled}
          onChangeText={(text) => draft.change({ text })}
          className={cn(DRAFT_FIELD, "px-3 pb-1 pt-2.5")}
          style={{ maxHeight: fieldHeight }}
          {...watch("text")}
        />
        {item.attachments.length > 0 ? (
          <View className="px-3 pt-1">
            <DraftFiles names={item.attachments} />
          </View>
        ) : null}
        <View className="flex-row flex-wrap items-center justify-end gap-1 p-1.5">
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
          <IconButton
            icon="trash"
            label={gt`Discard`}
            disabled={disabled}
            onPress={() => props.onAction("discard")}
          />
          <Button
            icon="paperplane"
            tone={lead === "filled" ? "primary" : "secondary"}
            label={draft.failed ? gt`Try again` : gt`Send`}
            accessibilityLabel={
              draft.sendTarget ? gt`Send to ${{ name: draft.sendTarget }}` : gt`Send`
            }
            disabled={!draft.canSend}
            onPress={() => {
              if (draft.canSend) props.onAction(draft.action());
            }}
          />
        </View>
        {lead === "off" ? (
          <View className="px-3 pb-2">
            <InboxItemActionHint lead={lead} />
          </View>
        ) : null}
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

const DraftRow = (props: { readonly label: string; readonly children: ReactNode }) => (
  <View className="flex-row items-start gap-3">
    <AppText textRole="footnote" className="w-16 py-1.5 text-foreground-muted">
      {props.label}
    </AppText>
    <View className="min-w-0 flex-1">{props.children}</View>
  </View>
);

/** Everybody it goes to. A tap says their numbers, and who is in a group with a name. */
function DraftTo({ item }: { readonly item: CommaDraftItem }) {
  const gt = useGT();
  const [showsMore, setShowsMore] = useState(false);
  const { recipientName: name, recipientAddress } = item;
  const people = item.recipients?.length ? item.recipients : [{ name, address: recipientAddress }];
  const isNamedGroup =
    draftRecipient(item).isGroup && name !== "" && name !== recipientAddress && !name.includes(",");
  const link = emailDraftLinkInfo(item);
  const logo = <CommaServiceIcon platform={item.platform} size={18} />;
  const chips = isNamedGroup ? [{ name, address: "" }] : people;
  return (
    <View className="flex-row items-start gap-2 px-4 pb-2">
      {link ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={
            link.customLabel ?? (link.kind === "gmail" ? gt`Open in Gmail` : gt`Open in Comma`)
          }
          hitSlop={10}
          className="h-8 justify-center active:opacity-60"
          onPress={() => void Linking.openURL(link.url)}
        >
          {logo}
        </Pressable>
      ) : (
        <View className="h-8 justify-center">{logo}</View>
      )}
      <AppText className="leading-8 text-foreground-muted">
        <T context="who a message goes to">To</T>
      </AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showsMore }}
        className="min-w-0 flex-1 gap-1 active:opacity-70"
        onPress={() => setShowsMore(!showsMore)}
      >
        <View className="flex-row flex-wrap gap-1.5">
          {chips.map((person) => (
            <View
              key={person.address}
              className="min-h-8 max-w-full flex-row items-center gap-1.5 rounded-lg bg-foreground/5 px-2 py-1"
            >
              {isNamedGroup ? (
                <SymbolView
                  name="person.2"
                  size={15}
                  tintColorClassName="accent-foreground-muted"
                />
              ) : person.name && person.name !== person.address && isPerson(person.name) ? (
                <Face name={person.name} />
              ) : null}
              <AppText className="shrink font-t3-medium text-foreground">
                {person.name || person.address}
              </AppText>
            </View>
          ))}
        </View>
        {showsMore ? (
          people.map((person) => (
            <AppText
              key={person.address}
              selectable
              textRole="footnote"
              className="text-foreground-muted"
            >
              {person.name && person.name !== person.address
                ? `${person.name}  ${person.address}`
                : person.address}
            </AppText>
          ))
        ) : isNamedGroup ? (
          <AppText textRole="footnote" numberOfLines={2} className="text-foreground-muted">
            {people.map((person) => person.name || person.address).join(", ")}
          </AppText>
        ) : null}
      </Pressable>
    </View>
  );
}
