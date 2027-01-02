import { forkInboxBotKey } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkRequestReasons } from "@t3tools/client-runtime/state/fork-item-feedback";
import { type ForkTaskEntry, forkTaskKey } from "@t3tools/client-runtime/state/fork-tasks";
import { useGT, useMessages } from "gt-react";
import { AlarmClockOffIcon } from "lucide-react";

import { cn } from "../../lib/utils";
import { useNowMs } from "../../state/forkTaskPlan";
import { useForkTaskAct } from "../../state/forkTasks";
import { SnoozeMenu } from "../chat/ForkInboxSnooze";
import { AnswerPanel } from "../inbox/InboxQuestionReply";
import { InboxReply } from "../inbox/InboxReply";
import { ItemThumb } from "../inbox/ItemThumb";
import { Button } from "../ui/button";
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
  // The two that are always there stand apart from how it turned out.
  const under =
    answer.isFirst && answer.lastOutcome
      ? { [answer.lastOutcome]: <div aria-hidden className="my-1.5 h-px bg-border/60" /> }
      : undefined;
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
        placeholder={answer.placeholder}
        autoFocus={answer.focusesBox}
        pick={answer.pick}
        group={{
          ...answer.box,
          label: answer.isFirst ? gt`Reply to ${{ bot }}` : answer.shown.question,
        }}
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

/** What the user thinks of being given such a task. The task stays as it is. */
export function TaskThumb({ task }: { task: ForkTaskEntry }) {
  const m = useMessages();
  const { act, disabled } = useForkTaskAct(task);
  if (!task.rates) return null;
  return (
    <ItemThumb
      key={forkTaskKey(task)}
      given={task.feedback}
      reasons={forkRequestReasons(m)}
      disabled={disabled}
      onGive={(given) =>
        act({
          type: "rate",
          rating: given?.rating ?? null,
          ...(given?.reason ? { reason: given.reason } : {}),
          ...(given?.words ? { words: given.words } : {}),
        })
      }
    />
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
