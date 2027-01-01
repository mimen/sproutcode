import { forkInboxAgo } from "@t3tools/client-runtime/state/fork-inbox-exchange";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useNavigation } from "@react-navigation/native";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { RowPressable } from "../../components/ui/RowPressable";
import { Sheet } from "../../components/ui/Sheet";
import { inboxActions } from "../../state/fork-inbox-list";
import type { ForkQuestions, ForkRequestItem } from "../../state/use-fork-questions";
import { InboxKindIcon, InboxQuick } from "../inbox/InboxFacts";
import { InboxLine } from "../inbox/InboxRow";
import { InboxNews } from "../inbox/InboxTalk";

/** Everything the thread asks, in the order of the Inbox, and what of it is put off. */
export function ForkRequestsSheet({ questions }: { readonly questions: ForkQuestions }) {
  return questions.isListing ? <Requests questions={questions} /> : null;
}

function Requests({ questions }: { readonly questions: ForkQuestions }) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { items, snoozed, nowMs } = questions;
  const [isOpen, setOpen] = useState(true);
  const [picked, setPicked] = useState<ForkRequestItem | null>(null);
  const line = (entry: ForkInboxEntry, topic: string, end: ReactNode) => (
    <InboxLine
      icon={<InboxKindIcon category={entry.category} via={entry.via} />}
      title={entry.title}
      {...(topic && topic !== entry.title ? { subtitle: topic } : {})}
      end={end}
      below={entry.quick ? <InboxQuick /> : null}
    />
  );
  return (
    <Sheet
      title={gt`Requests`}
      open={isOpen}
      // What was picked opens once the sheet is gone, and nothing opens over it.
      onClose={() => {
        questions.setListing(false);
        if (!picked) return;
        if (picked.request || picked.itemId) questions.onOpen(picked);
        else navigation.navigate("ForkInboxItem", { item: forkInboxEntryId(picked.entry) });
      }}
    >
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
      >
        {items.map((item) => {
          const { entry } = item;
          const isCurrent = questions.current?.key === item.key;
          return (
            <RowPressable
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={[entry.title, item.topic].filter(Boolean).join(", ")}
              accessibilityState={{ selected: isCurrent }}
              className={isCurrent ? "bg-primary/10 active:bg-subtle" : "active:bg-subtle"}
              onPress={() => {
                setPicked(item);
                setOpen(false);
              }}
            >
              {line(
                entry,
                item.topic,
                entry.talk?.news ? (
                  <InboxNews news={entry.talk.news} />
                ) : (
                  <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
                    {forkInboxAgo(entry.createdAt, { nowMs, locale, m })}
                  </AppText>
                ),
              )}
            </RowPressable>
          );
        })}
        {snoozed.length > 0 ? (
          <View className={items.length > 0 ? "mt-2 border-t border-border pt-2" : undefined}>
            <AppText
              accessibilityRole="header"
              textRole="footnote"
              className="px-5 pb-1 font-t3-medium text-foreground-muted"
            >
              {gt({ context: "thread list section" })`Snoozed`}
            </AppText>
            {snoozed.map((entry) => (
              <View key={forkInboxEntryId(entry)}>
                {line(
                  entry,
                  "",
                  <Button
                    size="compact"
                    label={gt`Unsnooze`}
                    disabled={!questions.canOperate}
                    onPress={() => void inboxActions.wake(entry)}
                  />,
                )}
              </View>
            ))}
          </View>
        ) : null}
        {items.length + snoozed.length === 0 ? (
          <AppText textRole="body" className="px-5 py-4 text-foreground-muted">
            {gt`Nothing is waiting for you here.`}
          </AppText>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}
