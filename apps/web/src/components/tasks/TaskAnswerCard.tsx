import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkTaskFieldKey } from "@t3tools/client-runtime/state/fork-task-answer";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import type { ForkTaskField } from "@t3tools/contracts/forkTasks";
import { useGT } from "gt-react";
import { AlarmClockOffIcon } from "lucide-react";
import { useId } from "react";

import { cn } from "../../lib/utils";
import { useNowMs } from "../../state/forkTaskPlan";
import { useForkTaskAct } from "../../state/forkTasks";
import { SnoozeMenu } from "../chat/ForkInboxSnooze";
import { AnswerPanel } from "../inbox/InboxQuestionReply";
import { InboxReply } from "../inbox/InboxReply";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Toggle } from "../ui/toggle";
import { type Bots, TaskKindIcon } from "./TaskParts";
import { useTaskAnswer } from "./useTaskAnswer";

/** A task on the question card: pick how it turned out, fill in what goes with that, and send. */
export function TaskAnswerCard(props: {
  task: ForkTaskEntry;
  bots: Bots;
  /** The server has the answer. */
  onEnded: () => void;
}) {
  const { task } = props;
  const gt = useGT();
  const bot = props.bots.name(forkInboxBotKey(task));
  const answer = useTaskAnswer(task, bot, props.onEnded);
  const { value, fields, lastOutcome } = answer;
  const filled = value !== null && fields.length > 0 && (
    <Fields
      fields={fields}
      disabled={!answer.answerable}
      valueOf={(field) => answer.valueOf(forkTaskFieldKey(value, field))}
      onChange={(field, next) => answer.fill(forkTaskFieldKey(value, field), next)}
    />
  );
  const under = {
    ...(value === null ? {} : { [value]: filled }),
    // The two that are always there stand apart from how it turned out.
    [lastOutcome]: (
      <>
        {value === lastOutcome && filled}
        <div aria-hidden className="my-1.5 h-px bg-border/60" />
      </>
    ),
  };
  return (
    <div className="flex flex-col gap-2">
      {(answer.error ?? task.offline) && (
        <p
          role={answer.error ? "alert" : "status"}
          className={cn(
            "px-4 text-sm",
            answer.error ? "text-destructive-foreground" : "text-muted-foreground",
          )}
        >
          {answer.error ?? gt`Its machine can’t be reached. You can finish this once it’s back.`}
        </p>
      )}
      <InboxReply
        threadRef={answer.threadRef}
        draftId={answer.draftId}
        bot={bot}
        value={answer.words}
        onChange={answer.type}
        ready={answer.canSubmit}
        disabled={!answer.answerable}
        onSend={answer.submit}
        choices={
          <AnswerPanel
            icon={<TaskKindIcon kind={task.kind} />}
            topic={answer.shown.question}
            question={{
              ...answer,
              onPage: true,
              under,
            }}
          />
        }
      />
    </div>
  );
}

/** Choices this long have no room beside what they are about. */
const WIDE_CHOICES = 18;

function Fields(props: {
  fields: readonly ForkTaskField[];
  disabled: boolean;
  valueOf: (field: ForkTaskField) => string;
  onChange: (field: ForkTaskField, value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2 pt-1 pb-2.5 ps-9 pe-2 sm:ps-8">
      {props.fields.map((field, index) => {
        const { label, kind, options = [] } = field;
        const value = props.valueOf(field);
        const isWide = options.join("").length > WIDE_CHOICES;
        return (
          <div
            key={field.id}
            className={cn(
              "grid items-center gap-x-3 gap-y-1.5",
              !isWide && "grid-cols-[minmax(0,1fr)_9.5rem] max-sm:grid-cols-[minmax(0,1fr)_7.5rem]",
            )}
          >
            <label
              id={`${id}${index}-label`}
              htmlFor={kind === "choice" ? undefined : `${id}${index}`}
              dir="auto"
              className="min-w-0 text-sm text-foreground/85 wrap-anywhere"
            >
              {label}
            </label>
            {kind === "choice" ? (
              <div
                role="group"
                aria-labelledby={`${id}${index}-label`}
                className="flex flex-wrap gap-1.5"
              >
                {options.map((option) => (
                  <Toggle
                    key={option}
                    size="sm"
                    variant="outline"
                    disabled={props.disabled}
                    pressed={value === option}
                    onPressedChange={(isPressed) => props.onChange(field, isPressed ? option : "")}
                  >
                    {option}
                  </Toggle>
                ))}
              </div>
            ) : (
              <Input
                id={`${id}${index}`}
                size="sm"
                maxLength={2000}
                inputMode={kind === "number" ? "decimal" : undefined}
                disabled={props.disabled}
                value={value}
                onChange={(event) => props.onChange(field, event.currentTarget.value)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Puts a task off, or brings it back, as the Inbox does with a request. */
export function TaskSnooze({ task, onSnoozed }: { task: ForkTaskEntry; onSnoozed: () => void }) {
  const gt = useGT();
  const { act, disabled } = useForkTaskAct(task);
  const nowMs = useNowMs();
  return Date.parse(task.snoozedUntil ?? "") > nowMs ? (
    <Button
      size="xs"
      variant="ghost-muted"
      disabled={disabled}
      onClick={() => void act({ type: "snooze", until: null })}
    >
      <AlarmClockOffIcon />
      {gt({ context: "verb, end a snooze now" })`Wake`}
    </Button>
  ) : (
    <SnoozeMenu
      compact
      environmentId={task.environmentId}
      disabled={disabled}
      snooze={(until) =>
        void act({ type: "snooze", until }).then((isSnoozed) => isSnoozed && onSnoozed())
      }
    />
  );
}
