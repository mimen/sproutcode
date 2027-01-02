import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import {
  type ForkPaymentCard,
  forkPaymentCare,
  readForkPayment,
} from "@t3tools/client-runtime/state/fork-payment-card";
import { forkPaymentLink } from "@t3tools/client-runtime/state/fork-payment-marks";
import { forkTaskAmountLabel } from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import type { ForkTaskPayment } from "@t3tools/contracts/forkTaskPayment";
import { useGT, useLocale } from "gt-react";
import { ArrowUpRightIcon, CheckIcon, CopyIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import { Face } from "../chat/ForkDraftConversation";
import { InboxService } from "../inbox/InboxServiceIcon";
import { ItemActionButton, ItemActionHint } from "../inbox/ItemAction";
import { Button } from "../ui/button";
import { type Bots, TASK_CARD } from "./TaskParts";
import { useTaskAction } from "./useTaskAnswer";

const outside = { target: "_blank", rel: "noopener noreferrer" } as const;

function Row(props: { label: string; careful?: boolean; end?: ReactNode; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex min-h-11 items-center gap-4 border-t px-4 py-1.5",
        props.careful && "bg-warning-surface",
      )}
    >
      <dt className="w-20 shrink-0 text-muted-foreground">{props.label}</dt>
      <dd dir="auto" className="min-w-0 flex-1 wrap-anywhere">
        {props.children}
      </dd>
      {props.end}
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <Button size="sm" variant="outline" onClick={() => copyToClipboard(value, undefined)}>
      {isCopied ? <CheckIcon /> : <CopyIcon />}
      {isCopied ? gt`Copied` : gt({ context: "verb" })`Copy`}
    </Button>
  );
}

/** What is not as it was the last time they were paid, before anything to copy. */
function Band({
  care,
  note,
}: {
  care: NonNullable<ForkPaymentCard["care"]>;
  note: string | undefined;
}) {
  const gt = useGT();
  return (
    <div className="flex gap-2.5 border-t bg-warning-surface px-4 py-3">
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
      <div className="min-w-0">
        <p className="font-medium text-warning-foreground">
          {care === "new" ? gt`New details` : gt`Changed details`}
        </p>
        {note && (
          <p dir="auto" className="wrap-anywhere">
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

/** Someone to pay: who, how much, where to and what for, with a warning before where it goes. */
export function PaymentFacts(props: {
  payment: ForkTaskPayment;
  /** Where it is paid, which decides whose mark it gets. */
  address?: string | undefined;
  /** More rows. */
  rows?: ReactNode;
  children?: ReactNode;
}) {
  const { payment } = props;
  const gt = useGT();
  const locale = useLocale();
  const care = forkPaymentCare(payment);
  return (
    <section aria-label={payment.payee} className={cn(TASK_CARD, "@container/pay text-sm")}>
      <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <Face name={payment.payee} />
          <span dir="auto" className="min-w-0 text-base font-medium wrap-anywhere">
            {payment.payee}
          </span>
        </span>
        <span className="text-2xl font-medium tracking-tight tabular-nums">
          {forkTaskAmountLabel(payment, locale)}
        </span>
      </div>
      {care && <Band care={care} note={payment.payeeNote} />}
      <dl>
        <Row label={gt`Pay with`}>
          <InboxService service={payment.method} link={props.address} otherwise="bank" />
        </Row>
        {payment.to && (
          <Row label={gt`Send to`} careful={care !== null} end={<CopyButton value={payment.to} />}>
            <span className="font-medium">{payment.to}</span>
          </Row>
        )}
        <Row label={gt({ context: "what a payment is for" })`For`}>{payment.for}</Row>
        {props.rows}
      </dl>
      {props.children}
    </section>
  );
}

/** A payment the user makes, and the button for when it is paid. */
export function PaymentCard(props: {
  task: ForkTaskEntry;
  payment: ForkTaskPayment;
  bots: Bots;
  onEnded: () => void;
}) {
  const { task, payment } = props;
  const gt = useGT();
  const locale = useLocale();
  const { lead, press, disabled, error } = useTaskAction(
    task,
    props.bots.name(forkInboxBotKey(task)),
    props.onEnded,
  );
  const card = readForkPayment(task)!;
  const { paid, asks, leads, opens } = card;
  /** Only the button to press next is filled, and only as long as no answer is picked. */
  const leadOf = (button: typeof leads): ForkItemLead =>
    lead === "filled" && button !== leads ? "quiet" : lead;
  const more = (task.links ?? []).slice(1).flatMap(({ url }) => {
    const link = forkPaymentLink(url);
    return link ? [{ url, domain: link.domain }] : [];
  });
  return (
    <PaymentFacts
      payment={payment}
      address={card.address}
      rows={more.map(({ url, domain }) => (
        <Row key={url} label={gt({ context: "a web page" })`Link`}>
          <a href={url} className="inline-flex items-center gap-1 hover:underline" {...outside}>
            <bdi dir="ltr">{domain}</bdi>
            <ArrowUpRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
          </a>
        </Row>
      ))}
    >
      {task.state === "preparing" && (
        <p
          role="status"
          dir="auto"
          className="border-t px-4 py-3 text-muted-foreground wrap-anywhere"
        >
          {task.stopped}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t p-2">
        {opens === "unsafe" ? (
          <p role="alert" className="me-auto ps-2 text-warning-foreground">
            {gt`This link isn’t safe to open`}
          </p>
        ) : (
          opens && (
            <span className="me-auto min-w-0">
              <Button variant="ghost-muted" render={<a href={card.address} {...outside} />}>
                <span className="min-w-0 truncate">{gt`Open ${{ domain: opens.domain }}`}</span>
                <ArrowUpRightIcon />
              </Button>
            </span>
          )
        )}
        <ItemActionHint lead={lead} />
        <ItemActionButton lead={leadOf("paid")} disabled={disabled} onPress={() => press(paid)}>
          {gt`Mark ${{ amount: forkTaskAmountLabel(payment, locale, true) }} paid`}
          <CheckIcon aria-hidden />
        </ItemActionButton>
        {asks && (
          <ItemActionButton
            lead={leadOf("asks")}
            disabled={disabled}
            onPress={() => press(asks.action)}
          >
            <span dir="auto" className="min-w-0 truncate">
              {asks.label}
            </span>
          </ItemActionButton>
        )}
      </div>
      {error && (
        <p role="alert" className="border-t px-4 py-2 text-destructive-foreground">
          {error}
        </p>
      )}
    </PaymentFacts>
  );
}
