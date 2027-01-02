import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkPhoneHref, forkPhoneNumber } from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkTaskMinutesLabel } from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import { forkTaskOutcomes, forkTaskPart } from "@t3tools/contracts/forkTasks";
import { useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  HourglassIcon,
  MailIcon,
  MapPinIcon,
  PhoneIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import { inboxThreadRef } from "../../state/forkInbox";
import { InboxFrame, InboxProse } from "../inbox/InboxItem";
import { InboxReaderColumn } from "../inbox/InboxReader";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { PaymentCard } from "./PaymentCard";
import { TaskAnswerCard, TaskSnooze, TaskThumb } from "./TaskAnswerCard";
import { type Bots, TASK_CARD, useTaskDay } from "./TaskParts";
import { TaskTimeCard } from "./TaskTime";

function Copy({ label, value }: { label: string; value: string }) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <Button
      size="icon-xs"
      variant="ghost-muted"
      aria-label={isCopied ? gt`Copied` : gt`Copy ${{ label }}`}
      onClick={() => copyToClipboard(value, undefined)}
    >
      {isCopied ? <CheckIcon /> : <CopyIcon />}
    </Button>
  );
}

function Need({ label, end, children }: { label: string; end?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-start gap-4 py-1.5 ps-3.5 pe-1.5">
      <dt dir="auto" className="w-28 shrink-0 py-0.5 text-muted-foreground wrap-anywhere">
        {label}
      </dt>
      <dd dir="auto" className="min-w-0 flex-1 py-0.5 tabular-nums wrap-anywhere">
        {children}
      </dd>
      {end}
    </div>
  );
}

/** A number or address to reach someone at, under their name. */
const Reach = (props: { label: string; value: string; children: ReactNode }) => (
  <p className="flex items-center gap-1 text-sm text-muted-foreground tabular-nums">
    <span className="min-w-0 truncate">{props.children}</span>
    <Copy label={props.label} value={props.value} />
  </p>
);

const outside = { target: "_blank", rel: "noopener noreferrer" } as const;

/** Who to talk to and what to have at hand. */
function TaskNeeds({ task }: { task: ForkTaskEntry }) {
  const gt = useGT();
  const day = useTaskDay();
  const { contact, place, hours, facts = [], links = [], bring = [], notBefore } = task;
  const where = place && (place.address ?? place.name);
  const rows = [
    task.person && task.person !== contact?.name && (
      <Need key="person" label={gt`With`}>
        {task.person}
      </Need>
    ),
    place && (
      <Need
        key="place"
        label={gt`Where`}
        end={
          <Button
            size="xs"
            variant="outline"
            render={
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where ?? "")}`}
                {...outside}
              />
            }
          >
            <MapPinIcon />
            {gt`Directions`}
          </Button>
        }
      >
        {place.name}
        {place.address && <span className="block text-muted-foreground">{place.address}</span>}
      </Need>
    ),
    hours && (
      <Need key="hours" label={gt`Hours`}>
        {hours}
      </Need>
    ),
    notBefore && (
      <Need key="from" label={gt`Not before`}>
        {day.label(notBefore)}
      </Need>
    ),
    ...facts.map(({ label, value }) => (
      <Need key={`fact:${label}`} label={label} end={<Copy label={label} value={value} />}>
        {value}
      </Need>
    )),
    bring.length > 0 && (
      <Need key="bring" label={gt`Bring`}>
        <ul>
          {bring.map((thing) => (
            <li key={thing}>{thing}</li>
          ))}
        </ul>
      </Need>
    ),
    ...links.map(({ label, url }) => (
      <Need key={`link:${url}`} label={gt({ context: "a web page" })`Link`}>
        <a href={url} className="inline-flex items-center gap-1 hover:underline" {...outside}>
          {label}
          <ArrowUpRightIcon aria-hidden className="size-3.5 text-muted-foreground" />
        </a>
      </Need>
    )),
  ].filter(Boolean);
  if (!contact && rows.length === 0) return null;
  return (
    <div className={TASK_CARD}>
      {contact && (
        <div className="flex flex-wrap items-center gap-2 border-b p-3.5 last:border-b-0">
          <div className="min-w-44 flex-1">
            <p dir="auto" className="truncate text-base leading-6 font-medium">
              {contact.name}
            </p>
            {contact.company && (
              <p dir="auto" className="truncate text-sm leading-5 text-muted-foreground">
                {contact.company}
              </p>
            )}
            {contact.phone && (
              <Reach label={gt`Phone`} value={contact.phone}>
                <bdi dir="ltr">{forkPhoneNumber(contact.phone)}</bdi>
              </Reach>
            )}
            {contact.email && (
              <Reach label={gt`Email`} value={contact.email}>
                {contact.email}
              </Reach>
            )}
          </div>
          {contact.email && (
            <Button size="lg" variant="outline" render={<a href={`mailto:${contact.email}`} />}>
              <MailIcon />
              {gt({ context: "verb, write an email" })`Email`}
            </Button>
          )}
          {contact.phone && (
            <Button size="lg" variant="outline" render={<a href={forkPhoneHref(contact.phone)} />}>
              <PhoneIcon />
              {gt({ context: "verb, phone" })`Call`}
            </Button>
          )}
        </div>
      )}
      {rows.length > 0 && <dl className="divide-y divide-border/60 text-sm">{rows}</dl>}
    </div>
  );
}

/** How long it takes, whose turn it is, and by when or what is lost. */
function TaskFacts({ task, bot }: { task: ForkTaskEntry; bot: string }) {
  const gt = useGT();
  const m = useMessages();
  const day = useTaskDay();
  const { deadline } = task;
  const due = deadline && day.due(deadline.date);
  return (
    <>
      {!task.payment && (
        <span className="inline-flex shrink-0 items-center gap-1.5 tabular-nums">
          <ClockIcon aria-label={gt`Length`} className="size-3.5" />
          {forkTaskMinutesLabel(task.minutes, m)}
        </span>
      )}
      {task.waitingSince && (
        <span className="text-foreground">
          {task.untold ? gt`${{ bot }} hasn’t heard yet` : gt`Waiting on ${{ bot }}`}
        </span>
      )}
      {due && (
        <>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 tabular-nums",
              due.late ? "text-destructive-foreground" : "text-foreground",
            )}
          >
            <HourglassIcon aria-label={gt`Deadline`} className="size-3.5" />
            {due.label}
          </span>
          <span dir="auto">{gt`If missed: ${{ lost: deadline.lost }}`}</span>
        </>
      )}
    </>
  );
}

/** What the bot did and why it stopped, which nobody needs to do the task. */
function TaskBackground({ task, bot }: { task: ForkTaskEntry; bot: string }) {
  const gt = useGT();
  return (
    <Collapsible>
      <CollapsibleTrigger className="group/did -mx-1.5 flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 group-data-panel-open/did:rotate-90 rtl:rotate-180"
        />
        {gt`What ${{ bot }} did`}
        <span className="text-xs tabular-nums">{task.did.length}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="flex flex-col gap-2 ps-5 pt-2 text-sm leading-5.5">
          <ul className="flex flex-col gap-1">
            {task.did.map((step) => (
              <li key={step} className="flex gap-2">
                <CheckIcon aria-hidden className="mt-1 size-3.5 shrink-0 text-success-foreground" />
                <span dir="auto" className="min-w-0 wrap-anywhere">
                  {step}
                </span>
              </li>
            ))}
          </ul>
          <p dir="auto" className="text-muted-foreground wrap-anywhere">
            {task.stopped}
          </p>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

/** One open task, read as the Inbox reads a request: what to do, what it takes, how it went. */
export function TaskView(props: {
  task: ForkTaskEntry;
  bots: Bots;
  /** There is no list beside it. */
  alone: boolean;
  onBack: (() => void) | undefined;
  /** The way to the task before and after it. */
  steps: ReactNode;
  onEnded: () => void;
}) {
  const { task, bots } = props;
  const { script } = task;
  const part = forkTaskPart(task);
  const gt = useGT();
  const bot = bots.name(forkInboxBotKey(task));
  // Needed while they talk, before there is an outcome to pick. The likely one comes first.
  const find = task.kind === "conversation" ? (forkTaskOutcomes(task, "")[0]?.questions ?? []) : [];
  return (
    <InboxReaderColumn alone={props.alone}>
      <InboxFrame
        entry={task}
        bots={bots}
        onBack={props.onBack}
        // The list and the card have its icon.
        kind={<></>}
        facts={<TaskFacts task={task} bot={bot} />}
        actions={
          <>
            <TaskThumb task={task} />
            <TaskSnooze task={task} onSnoozed={props.onEnded} />
            {props.steps}
          </>
        }
      >
        <TaskTimeCard task={task} />
        <div className="flex flex-col gap-2 empty:hidden">
          {part && <InboxProse text={part} threadRef={inboxThreadRef(task)} />}
          {!task.payment && (
            <p dir="auto" className="text-sm text-muted-foreground wrap-anywhere">
              {gt`Done when: ${{ state: task.doneWhen }}`}
            </p>
          )}
        </div>
        {task.payment && (
          <PaymentCard task={task} payment={task.payment} bots={bots} onEnded={props.onEnded} />
        )}
        {/* The card has the links of a payment, by their real address. */}
        <TaskNeeds task={task.payment ? { ...task, links: [] } : task} />
        {script && (
          <section className={TASK_CARD}>
            <h3 className="flex h-10 items-center justify-between ps-3.5 pe-1.5 text-sm font-medium">
              {gt`What to say`}
              <Copy label={gt`What to say`} value={script} />
            </h3>
            <p
              dir="auto"
              className="px-3.5 pb-3.5 text-base leading-7 whitespace-pre-wrap text-pretty wrap-anywhere"
            >
              {script}
            </p>
          </section>
        )}
        {find.length > 0 && (
          <section className="text-sm">
            <h3 className="mb-1.5 font-medium">{gt`Find out`}</h3>
            <ul className="flex list-disc flex-col gap-1 ps-5 leading-6 marker:text-muted-foreground">
              {find.map(({ id, question }) => (
                <li key={id} dir="auto">
                  {question}
                </li>
              ))}
            </ul>
          </section>
        )}
        <TaskBackground task={task} bot={bot} />
        <TaskAnswerCard task={task} bots={bots} onEnded={props.onEnded} />
      </InboxFrame>
    </InboxReaderColumn>
  );
}
