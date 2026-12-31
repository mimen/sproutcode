import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkPhoneHref, forkPhoneNumber } from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkTaskAnswers, type ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import {
  FORK_TASK_REASONS,
  forkTaskMinutesLabel,
  forkTaskReasonLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskHandBackReason } from "@t3tools/contracts/forkTasks";
import { Link } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  MailIcon,
  MapPinIcon,
  PhoneIcon,
  Undo2Icon,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { inboxThreadRef } from "../../state/forkInbox";
import { useForkTaskAct, useForkTaskDraft } from "../../state/forkTasks";
import { buildThreadRouteParams } from "../../threadRoutes";
import { InboxSource } from "../inbox/InboxSource";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Toggle } from "../ui/toggle";
import { type Bots, TASK_CARD, useTaskDay } from "./TaskParts";

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd dir="auto" className="min-w-0 wrap-anywhere">
        {children}
      </dd>
    </div>
  );
}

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

const outside = { target: "_blank", rel: "noopener noreferrer" } as const;

/** Everything the user needs in front of them while they do it. */
function TaskNeeds({ task }: { task: ForkTaskEntry }) {
  const gt = useGT();
  const day = useTaskDay();
  const { contact, place, hours, facts = [], links = [], bring = [], notBefore, deadline } = task;
  const where = place && (place.address ?? place.name);
  const rows = [
    contact?.phone && (
      <Need key="phone" label={gt`Phone`} end={<Copy label={gt`Phone`} value={contact.phone} />}>
        <span dir="ltr">{forkPhoneNumber(contact.phone)}</span>
      </Need>
    ),
    contact?.email && (
      <Need key="email" label={gt`Email`} end={<Copy label={gt`Email`} value={contact.email} />}>
        {contact.email}
      </Need>
    ),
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
    deadline && (
      <Need key="deadline" label={gt`Deadline`}>
        {day.isOver(deadline.date) ? (
          <span className="text-destructive-foreground">
            {gt`Was due ${{ date: day.label(deadline.date) }}`}
          </span>
        ) : (
          day.label(deadline.date)
        )}
        <span className="block text-muted-foreground">{gt`If missed: ${{ lost: deadline.lost }}`}</span>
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
        <div className="flex items-center gap-2 border-b p-3.5 last:border-b-0">
          <div className="min-w-0 flex-1">
            <p dir="auto" className="truncate text-base leading-6 font-medium">
              {contact.name}
            </p>
            {contact.company && (
              <p dir="auto" className="truncate text-sm leading-5 text-muted-foreground">
                {contact.company}
              </p>
            )}
          </div>
          {contact.email && (
            <Button
              size="lg"
              variant={contact.phone ? "outline" : "default"}
              render={<a href={`mailto:${contact.email}`} />}
            >
              <MailIcon />
              {gt({ context: "verb, write an email" })`Email`}
            </Button>
          )}
          {contact.phone && (
            <Button size="lg" render={<a href={forkPhoneHref(contact.phone)} />}>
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

function Questions({ task }: { task: ForkTaskEntry }) {
  const gt = useGT();
  const id = useId();
  const draft = useForkTaskDraft(task);
  if (!task.questions?.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-sm font-medium">{gt({
        context: "questions to ask someone",
      })`Ask`}</h3>
      <ol className="flex flex-col gap-3">
        {task.questions.map((question, index) => (
          <li
            key={question}
            className="grid gap-x-5 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-center"
          >
            <label htmlFor={`${id}-${index}`} dir="auto" className="text-sm leading-6">
              {question}
            </label>
            <Input
              id={`${id}-${index}`}
              size="sm"
              maxLength={2000}
              value={draft.answers[question] ?? ""}
              onChange={(event) => draft.setAnswer(question, event.currentTarget.value)}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Where the user says what became of it. */
function TaskFoot({
  task,
  bots,
  onEnded,
}: {
  task: ForkTaskEntry;
  bots: Bots;
  onEnded: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const draft = useForkTaskDraft(task);
  const { act, error, disabled } = useForkTaskAct(task);
  const [handing, setHanding] = useState(false);
  const [reason, setReason] = useState<ForkTaskHandBackReason | undefined>();
  const end = async (action: Parameters<typeof act>[0]) => {
    if (!(await act(action))) return;
    draft.clear();
    onEnded();
  };
  const note = draft.note.trim() || undefined;
  const answers = forkTaskAnswers(task, draft);
  return (
    <div className="shrink-0 border-t">
      <div className="mx-auto flex w-full max-w-[53rem] flex-col gap-3 px-4 py-3 sm:px-8">
        {error && (
          <p role="alert" className="text-sm text-destructive-foreground">
            {error}
          </p>
        )}
        {task.offline && (
          <p role="status" className="text-sm text-muted-foreground">
            {gt`Its machine can’t be reached. You can finish this once it’s back.`}
          </p>
        )}
        {handing && (
          <>
            <h3 className="flex items-center gap-1.5 text-sm font-medium">
              <Undo2Icon aria-hidden className="size-4 text-muted-foreground" />
              {gt`Hand back to ${{ bot: bots.name(forkInboxBotKey(task)) }}`}
            </h3>
            <div role="group" aria-label={gt`Reason`} className="flex flex-wrap gap-1.5">
              {FORK_TASK_REASONS.map((id) => (
                <Toggle
                  key={id}
                  variant="outline"
                  pressed={reason === id}
                  onPressedChange={(pressed) => setReason(pressed ? id : undefined)}
                >
                  {forkTaskReasonLabel(id, m)}
                </Toggle>
              ))}
            </div>
          </>
        )}
        <div className="flex items-center gap-2 max-sm:flex-wrap">
          <div className="flex min-w-0 flex-1 max-sm:basis-full">
            <Textarea
              rows={1}
              maxLength={4000}
              aria-label={handing ? gt`Reason (optional)` : gt`Note (optional)`}
              placeholder={handing ? gt`Reason (optional)` : gt`How did it go?`}
              value={draft.note}
              onChange={(event) => draft.setNote(event.currentTarget.value)}
            />
          </div>
          {handing ? (
            <>
              <span className="flex-1 sm:hidden" />
              <Button variant="ghost-muted" onClick={() => setHanding(false)}>
                {gt`Cancel`}
              </Button>
              <Button
                disabled={disabled}
                onClick={() =>
                  void end({
                    type: "hand-back",
                    ...(reason ? { reason } : {}),
                    ...(note ? { note } : {}),
                  })
                }
              >
                {gt`Hand back`}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="ghost-muted"
                disabled={disabled}
                onClick={() => void end({ type: "drop" })}
              >
                {gt({ context: "verb, decide not to do a task" })`Drop`}
              </Button>
              <Button variant="ghost-muted" disabled={disabled} onClick={() => setHanding(true)}>
                <Undo2Icon />
                {gt`Hand back`}
              </Button>
              <span className="flex-1 sm:hidden" />
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() =>
                  void end({
                    type: "done",
                    ...(answers.length ? { answers } : {}),
                    ...(note ? { note } : {}),
                  })
                }
              >
                <CheckIcon />
                {gt({ context: "a task the user finished" })`Done`}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm leading-5">{children}</dd>
    </div>
  );
}

export function TaskView(props: { task: ForkTaskEntry; bots: Bots; onEnded: () => void }) {
  const { task, bots } = props;
  const gt = useGT();
  const m = useMessages();
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto">
        <article className="mx-auto grid w-full max-w-[53rem] gap-x-8 gap-y-5 px-4 pt-5 pb-8 sm:px-8 sm:pt-7 lg:grid-cols-[minmax(0,1fr)_11rem] lg:gap-y-6">
          <h2 dir="auto" className="text-xl font-medium tracking-tight text-pretty lg:col-span-2">
            {task.title}
          </h2>
          <div className="flex min-w-0 flex-col gap-6 max-lg:order-2">
            <dl className="flex flex-col gap-2.5 text-sm leading-5.5">
              <Line label={gt`Already done`}>
                <ul className="flex flex-col gap-0.5">
                  {task.did.map((step) => (
                    <li key={step} className="flex gap-2">
                      <CheckIcon
                        aria-hidden
                        className="mt-1 size-3.5 shrink-0 text-success-foreground"
                      />
                      <span className="min-w-0">{step}</span>
                    </li>
                  ))}
                </ul>
              </Line>
              <Line label={gt`Stopped by`}>{task.stopped}</Line>
              <Line label={gt`Your part`}>
                <span className="font-medium">{task.part}</span>
              </Line>
              <Line label={gt`Done when`}>{task.doneWhen}</Line>
            </dl>
            <TaskNeeds task={task} />
            {task.script && (
              <section>
                <h3 className="mb-2 text-sm font-medium">{gt`What to say`}</h3>
                <p dir="auto" className="text-sm leading-6 whitespace-pre-wrap wrap-anywhere">
                  {task.script}
                </p>
              </section>
            )}
            <Questions task={task} />
          </div>
          <dl className="flex gap-x-10 gap-y-5 max-lg:order-1 lg:flex-col">
            <Fact label={gt`Length`}>
              <span className="flex items-center gap-1.5 tabular-nums">
                <ClockIcon aria-hidden className="size-3.5 text-muted-foreground" />
                {forkTaskMinutesLabel(task.minutes, m)}
              </span>
            </Fact>
            <Fact label={gt({ context: "the bot a task came from" })`From`}>
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams(inboxThreadRef(task))}
                className="flex min-w-0 items-center gap-1.5 hover:underline"
              >
                <InboxSource source={forkInboxBotKey(task)} bots={bots} />
                <ArrowUpRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </Link>
            </Fact>
          </dl>
        </article>
      </div>
      <TaskFoot task={task} bots={bots} onEnded={props.onEnded} />
    </div>
  );
}
