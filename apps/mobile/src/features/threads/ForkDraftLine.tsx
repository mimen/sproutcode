// fork: comma-drafts. An open draft where its agent wrote it: one line, which opens it on the composer.
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useGT, useMessages } from "gt-react-native";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { inboxActions } from "../../state/fork-inbox-list";
import type { ForkQuestions } from "../../state/use-fork-questions";
import { CommaServiceIcon } from "./CommaServiceIcon";
import type { CommaDraftItem } from "./useOpenDraft";

export function ForkDraftLine(props: {
  readonly item: CommaDraftItem;
  readonly questions: ForkQuestions;
}) {
  const { item, questions } = props;
  const gt = useGT();
  const m = useMessages();
  const request = questions.pending.find(({ requestId }) => String(requestId) === item.id);
  const stage = request ? questions.draftStage(request) : "open";
  const wakes =
    item.forkSnoozedUntil && Date.parse(item.forkSnoozedUntil) > questions.nowMs
      ? item.forkSnoozedUntil
      : null;
  const isOnComposer = questions.current?.key === item.id && !questions.isShelved;
  const status = {
    dismissed: gt`Discarded`,
    sending: gt`Sending…`,
    withAgent: gt`With the agent`,
    unconfirmed: gt`Not confirmed`,
    unsent: gt`Not sent`,
    open: wakes
      ? snoozeWakeLabel(wakes, { now: new Date(questions.nowMs).toISOString() }, m)
      : gt`Not sent yet`,
  }[stage];
  const isUrgent = stage === "unconfirmed" || stage === "unsent";
  const canOpen = request !== undefined && !wakes && (isUrgent || stage === "open");
  const text = item.subject || item.text;
  const name = item.recipientName || item.recipientAddress;
  // Alone on the composer, which names the person, the line says what it is about.
  const isNamedBelow = isOnComposer && questions.items.length === 1;
  return (
    <View className="mb-3 flex-row items-center rounded-xl border border-foreground/15">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[item.forkTitle, name, status].filter(Boolean).join(", ")}
        accessibilityState={{ disabled: !canOpen, selected: isOnComposer }}
        disabled={!canOpen}
        className="min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 px-3 py-2 active:opacity-60"
        onPress={() => request && questions.onOpen({ key: request.requestId, request })}
      >
        {isNamedBelow ? (
          <AppText numberOfLines={1} className="min-w-0 flex-1 font-t3-medium text-foreground">
            {item.forkTitle || text}
          </AppText>
        ) : (
          <>
            <CommaServiceIcon platform={item.platform} size={16} />
            <AppText
              numberOfLines={1}
              className="max-w-[50%] shrink-0 font-t3-medium text-foreground"
            >
              {name}
            </AppText>
            <AppText numberOfLines={1} className="min-w-0 flex-1 text-foreground-muted">
              {text}
            </AppText>
          </>
        )}
        <AppText
          textRole="footnote"
          className={cn(
            "shrink-0",
            isUrgent
              ? "text-danger-foreground"
              : isOnComposer
                ? "text-adaptive-indigo-600-300"
                : "text-foreground-muted",
          )}
        >
          {status}
        </AppText>
        {canOpen ? (
          <SymbolView
            name="chevron.right"
            size={11}
            weight="semibold"
            tintColorClassName="accent-foreground-muted"
          />
        ) : null}
      </Pressable>
      {wakes && request && stage === "open" && questions.canOperate ? (
        <Pressable
          accessibilityRole="button"
          className="min-h-[44px] justify-center px-3 active:opacity-60"
          onPress={() => void inboxActions.snooze(questions.entryOf(request), item, null)}
        >
          <AppText textRole="footnote" className="font-t3-medium text-foreground">
            {gt({ context: "verb, end a snooze now" })`Wake`}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}
