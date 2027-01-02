import { useAtomValue } from "@effect/atom-react";
import { forkItemLead, type ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import { forkPaymentCare, readForkPayment } from "@t3tools/client-runtime/state/fork-payment-card";
import { forkPaymentLink } from "@t3tools/client-runtime/state/fork-payment-marks";
import { readForkTaskDraft } from "@t3tools/client-runtime/state/fork-task-answer";
import { forkTaskAmountLabel } from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import type { ForkTaskPayment } from "@t3tools/contracts/forkTaskPayment";
import type { ForkTaskAction } from "@t3tools/contracts/forkTasks";
import { useGT, useLocale, useMessages } from "gt-react-native";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { userInputDraftsByRequestKeyAtom } from "../../state/fork-answer-drafts";
import { useDraftFiles } from "../../state/fork-answer-files";
import { forkTaskCard } from "../../state/fork-tasks";
import { InboxItemActionHint } from "../inbox/InboxItemAction";
import { InboxService } from "../inbox/InboxServiceMark";
import { Face } from "../threads/CommaDraftWindow";
import { QUESTION_CARD } from "../threads/forkQuestionPlaces";
import { CopyButton, Row, Value } from "./ForkTaskDetails";

const NO_DRAFT = {};

function PageLink(props: { readonly domain: string; readonly url: string }) {
  const gt = useGT();
  return (
    <Pressable
      accessibilityRole="link"
      className="min-h-[44px] flex-row items-center justify-center gap-1.5 active:opacity-60"
      onPress={() => void tryOpenExternalUrl(props.url)}
    >
      <AppText textRole="body" className="shrink font-t3-medium text-primary-text">
        {gt`Open ${{ domain: props.domain }}`}
      </AppText>
      <SymbolView name="arrow.up.right" size={13} tintColorClassName="accent-primary-text" />
    </Pressable>
  );
}

/** Someone to pay: who, how much, where to and what for, with a warning before where it goes. */
export function ForkPaymentFacts(props: {
  readonly payment: ForkTaskPayment;
  /** Where it is paid, which decides whose mark it gets. */
  readonly address?: string | undefined;
  readonly children?: ReactNode;
}) {
  const { payment } = props;
  const gt = useGT();
  const locale = useLocale();
  const care = forkPaymentCare(payment);
  return (
    <View className={cn(QUESTION_CARD, "mb-4")}>
      <View className="min-h-16 flex-row flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
        <Face name={payment.payee} />
        <AppText selectable textRole="body" className="min-w-24 flex-1 font-t3-medium">
          {payment.payee}
        </AppText>
        <AppText selectable textRole="title" className="font-t3-medium tabular-nums">
          {forkTaskAmountLabel(payment, locale)}
        </AppText>
      </View>
      {care ? (
        <View className="flex-row gap-2.5 border-t border-warning-border bg-warning px-4 py-3">
          <SymbolView
            name="exclamationmark.triangle"
            size={17}
            tintColorClassName="accent-warning-foreground"
          />
          <View className="min-w-0 flex-1 gap-0.5">
            <AppText textRole="footnote" className="font-t3-medium text-warning-foreground">
              {care === "new" ? gt`New details` : gt`Changed details`}
            </AppText>
            {payment.payeeNote ? (
              <AppText selectable textRole="footnote">
                {payment.payeeNote}
              </AppText>
            ) : null}
          </View>
        </View>
      ) : null}
      <Row label={gt`Pay with`}>
        <InboxService service={payment.method} link={props.address} otherwise="bank" />
      </Row>
      {payment.to ? (
        <Row
          label={gt`Send to`}
          careful={care !== null}
          action={<CopyButton label={gt`Send to`} value={payment.to} />}
        >
          <Value>{payment.to}</Value>
        </Row>
      ) : null}
      <Row label={gt({ context: "what a payment is for" })`For`}>
        <Value>{payment.for}</Value>
      </Row>
      {props.children}
    </View>
  );
}

/** A payment the user makes, and the button for when it is paid. */
export function ForkPaymentCard(props: {
  readonly task: ForkTaskEntry;
  readonly payment: ForkTaskPayment;
  /** Null once it is closed, when there is nothing left to press. */
  readonly onPress: ((action: ForkTaskAction) => void) | null;
  readonly disabled: boolean;
}) {
  const { task, payment, onPress } = props;
  const gt = useGT();
  const locale = useLocale();
  const { asked, requestKey, draftKey } = forkTaskCard(task, useMessages());
  const stored = useAtomValue(userInputDraftsByRequestKeyAtom, (all) => all[requestKey]);
  const { picked, words, filled } = readForkTaskDraft(asked, stored ?? NO_DRAFT);
  const { count: files } = useDraftFiles(draftKey, task.environmentId);
  const lead = forkItemLead({
    isPicked: picked !== null,
    holdsUnsent: words.trim() !== "" || Object.keys(filled).length > 0 || files > 0,
  });
  const card = readForkPayment(task)!;
  const { paid, asks, leads, opens } = card;
  const more = (task.links ?? []).slice(1).flatMap(({ url }) => {
    const link = forkPaymentLink(url);
    return link ? [{ url, domain: link.domain }] : [];
  });
  /** Only the button to press next is filled, and only as long as no answer is picked. */
  const toneOf = (button: typeof leads): "primary" | "secondary" => {
    const own: ForkItemLead = lead === "filled" && button !== leads ? "quiet" : lead;
    return own === "filled" || (own === "off" && button === leads) ? "primary" : "secondary";
  };
  const isOff = props.disabled || lead === "off";
  const pay = (
    <Button
      fullWidth
      icon="checkmark"
      tone={toneOf("paid")}
      label={gt`Mark ${{ amount: forkTaskAmountLabel(payment, locale, true) }} paid`}
      disabled={isOff}
      onPress={() => onPress?.(paid)}
    />
  );
  return (
    <ForkPaymentFacts payment={payment} address={card.address}>
      {more.map(({ url, domain }) => (
        <View key={url} className="items-start border-t border-border px-4">
          <PageLink url={url} domain={domain} />
        </View>
      ))}
      {task.state === "preparing" ? (
        <AppText
          selectable
          textRole="footnote"
          className="border-t border-border px-4 py-3 text-foreground-muted"
        >
          {task.stopped}
        </AppText>
      ) : null}
      {opens || onPress ? (
        <View className="gap-2 border-t border-border p-3">
          {opens === "unsafe" ? (
            <AppText textRole="footnote" className="px-1 text-warning-foreground">
              {gt`This link isn’t safe to open`}
            </AppText>
          ) : opens ? (
            <PageLink url={card.address!} domain={opens.domain} />
          ) : null}
          {onPress ? (
            <>
              {asks ? (
                <Button
                  fullWidth
                  tone={toneOf("asks")}
                  label={asks.label}
                  disabled={isOff}
                  onPress={() => onPress(asks.action)}
                />
              ) : null}
              {pay}
              <InboxItemActionHint lead={lead} />
            </>
          ) : null}
        </View>
      ) : null}
    </ForkPaymentFacts>
  );
}
