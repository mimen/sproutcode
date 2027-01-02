// fork: comma-drafts. The parts of the small compose window a draft is written in. They only draw.
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { Button } from "../../components/ui/Button";
import { InboxItemActionHint } from "../inbox/InboxItemAction";
import { emailDraftLinkInfo } from "@t3tools/client-runtime/state/fork-bots";
import { draftRecipient, personFace } from "@t3tools/client-runtime/state/fork-draft-people";
import { forkPhoneNumber } from "@t3tools/client-runtime/state/fork-inbox-text";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { T, useGT } from "gt-react-native";
import type { ComponentRef, ReactNode, RefObject } from "react";
import { Linking, Pressable, View } from "react-native";

import { PierreEntryIcon } from "../../components/PierreEntryIcon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { CommaServiceIcon } from "./CommaServiceIcon";
import { AccessQuietButton, AccessSnooze, useAccessStacked } from "./ForkAccessFrame";

type CommaDraftItem = Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>;

const LINE = "border-border";
/** A field without a box of its own, since the window is the box. */
export const DRAFT_FIELD = "min-h-0 rounded-none border-0 bg-transparent px-0 leading-6";

const TONES = [
  ["bg-adaptive-violet-500-a12-a16", "text-adaptive-violet-700-300"],
  ["bg-adaptive-amber-500-a12-a16", "text-adaptive-amber-700-300"],
  ["bg-adaptive-emerald-500-a12-a16", "text-adaptive-emerald-600-400"],
  ["bg-adaptive-rose-500-a12-a16", "text-adaptive-rose-700-300"],
] as const;

export function Face({ name }: { readonly name: string }) {
  const { initials, tone } = personFace(name, TONES.length);
  const [back, ink] = TONES[tone]!;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={cn("size-[22px] items-center justify-center rounded-full", back)}
    >
      <AppText
        allowFontScaling={false}
        className={cn("font-t3-medium uppercase", ink)}
        style={{ fontSize: 10, lineHeight: 13 }}
      >
        {initials}
      </AppText>
    </View>
  );
}

/** "To" and "Subject" start what they name in one column. */
export function DraftLine(props: {
  readonly label: string;
  readonly children: ReactNode;
  readonly end?: ReactNode;
}) {
  const stacked = useAccessStacked();
  return (
    <View className={cn(LINE, "min-h-[52px] flex-row items-start gap-2 border-b px-4 py-2.5")}>
      <View className={cn("min-w-0 flex-1", stacked ? "gap-1" : "flex-row items-start gap-2")}>
        <AppText
          className={cn("py-1 text-base leading-6 text-foreground-muted", !stacked && "w-16")}
        >
          {props.label}
        </AppText>
        <View className={cn("min-w-0", !stacked && "flex-1")}>{props.children}</View>
      </View>
      {props.end}
    </View>
  );
}

/** A channel, group or number has no initials, so there the app's logo is in the chip. */
export function DraftRecipient({ item }: { readonly item: CommaDraftItem }) {
  const gt = useGT();
  const { platform, recipientName: name } = item;
  const { isPerson: person, isGroup, line: address } = draftRecipient(item);
  const logo = <CommaServiceIcon platform={platform} size={19} />;
  const linkInfo = emailDraftLinkInfo(item);
  return (
    <DraftLine
      label={gt({ context: "who a message goes to" })`To`}
      end={
        linkInfo ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={
              linkInfo.customLabel ??
              (linkInfo.kind === "gmail" ? gt`Open in Gmail` : gt`Open in Comma`)
            }
            className="-my-1.5 -mr-3 min-h-[44px] min-w-[44px] flex-row items-center justify-center gap-3 px-3 active:opacity-60"
            onPress={() => void Linking.openURL(linkInfo.url)}
          >
            {person ? logo : null}
            <SymbolView
              name="arrow.up.right"
              size={14}
              weight="medium"
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        ) : undefined
      }
    >
      <View className="min-h-8 max-w-full flex-row items-center gap-1.5 self-start rounded-lg bg-foreground/5 py-1 pl-1.5 pr-2.5">
        {person ? <Face name={name} /> : logo}
        <AppText className="shrink font-t3-medium text-base leading-6 text-foreground">
          {name}
        </AppText>
      </View>
      {address !== "" ? (
        <View className="flex-row flex-wrap items-center gap-1.5 pt-0.5">
          <AppText selectable className="text-sm leading-5 text-foreground-muted">
            {isGroup ? address : forkPhoneNumber(address)}
          </AppText>
          {item.newConversation === true ? (
            <View className="rounded-full bg-foreground/8 px-2 py-0.5">
              <AppText className="font-t3-medium text-xs leading-4 text-foreground-muted">
                <T>New thread</T>
              </AppText>
            </View>
          ) : null}
        </View>
      ) : item.newConversation === true ? (
        <View className="self-start pt-1">
          <View className="rounded-full bg-foreground/8 px-2 py-0.5">
            <AppText className="font-t3-medium text-xs leading-4 text-foreground-muted">
              <T>New thread</T>
            </AppText>
          </View>
        </View>
      ) : null}
    </DraftLine>
  );
}

/** The files a message carries, by name. */
export function DraftFiles({ names }: { readonly names: readonly string[] }) {
  if (names.length === 0) return null;
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {[...new Set(names)].map((name) => (
        <View
          key={name}
          className="min-h-8 max-w-full flex-row items-center gap-1.5 rounded-lg border border-border px-2 py-1"
        >
          <PierreEntryIcon path={name} kind="file" size={14} />
          <AppText className="shrink text-sm leading-5 text-foreground">{name}</AppText>
        </View>
      ))}
    </View>
  );
}

/** What the last send, Comma or the conversation did to the draft since it was written. */
export function DraftNotice(props: { readonly urgent?: boolean; readonly children: string }) {
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      {...(props.urgent ? { accessibilityRole: "alert" as const } : {})}
      className="flex-row items-start gap-2 px-4 pb-3"
    >
      <View className="h-5 justify-center">
        <SymbolView
          name={props.urgent ? "exclamationmark.circle" : "info.circle"}
          size={16}
          tintColorClassName={props.urgent ? "accent-danger-foreground" : "accent-foreground-muted"}
        />
      </View>
      <AppText
        className={cn(
          "min-w-0 flex-1 text-sm leading-5",
          props.urgent ? "font-t3-medium text-danger-foreground" : "text-foreground-muted",
        )}
      >
        {props.children}
      </AppText>
    </View>
  );
}

/** One row: what can wait on the left, Send on the right. Very large text stacks it. */
export function DraftActions({
  ref,
  ...props
}: {
  readonly ref: RefObject<ComponentRef<typeof View> | null>;
  readonly disabled: boolean;
  readonly isSnoozed?: boolean;
  readonly onSnooze?: (until: string | null) => void;
  readonly onUndo: (() => void) | undefined;
  readonly onDiscard?: () => void;
  readonly sendLabel: string;
  readonly lead: ForkItemLead;
  readonly canSend: boolean;
  readonly onSend: () => void;
}) {
  const gt = useGT();
  const stacked = useAccessStacked();
  const { disabled, onSnooze, onUndo, onDiscard } = props;
  const quiet = (
    <>
      {onSnooze ? (
        <AccessSnooze snoozed={props.isSnoozed === true} disabled={disabled} onSnooze={onSnooze} />
      ) : null}
      {onUndo ? (
        <AccessQuietButton
          label={gt`Undo edits`}
          mark={
            <SymbolView
              name="arrow.uturn.backward"
              size={18}
              tintColorClassName="accent-foreground-muted"
            />
          }
          disabled={disabled}
          onPress={onUndo}
        />
      ) : null}
      {stacked ? null : <View className="flex-1" />}
      {onDiscard ? (
        <AccessQuietButton label={gt`Discard`} disabled={disabled} onPress={onDiscard} />
      ) : null}
    </>
  );
  return (
    <View
      ref={ref}
      collapsable={false}
      className={cn(
        LINE,
        "border-t p-2",
        stacked ? "flex-col-reverse gap-2" : "min-h-[60px] flex-row items-center gap-1",
      )}
    >
      {!stacked || onSnooze || onUndo || onDiscard ? (
        stacked ? (
          <View className="flex-row flex-wrap items-center gap-1">{quiet}</View>
        ) : (
          quiet
        )
      ) : null}
      <View className={cn("gap-1.5", !stacked && "min-w-0 shrink items-end")}>
        <Button
          fullWidth={stacked}
          tone={props.lead === "quiet" ? "secondary" : "primary"}
          icon="paperplane"
          label={props.sendLabel}
          disabled={!props.canSend}
          onPress={props.onSend}
        />
        <InboxItemActionHint lead={props.lead} />
      </View>
    </View>
  );
}
