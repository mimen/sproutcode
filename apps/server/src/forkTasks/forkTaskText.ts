import type { ForkTask, ForkTaskHandBackReason } from "@t3tools/contracts/forkTasks";

const REASONS: Record<ForkTaskHandBackReason, string> = {
  "agent-can": "An agent can do this.",
  "user-cannot": "They cannot do this.",
  missing: "Something is missing.",
  "not-needed": "It is not needed.",
};

/** What the task's own thread reads once the user is finished with it, or took that back. */
export function forkTaskMessage(task: ForkTask): string {
  const { result } = task;
  const about = `${task.title} · ${task.id} · version ${task.version}`;
  const answers = (task.questions ?? []).flatMap((question, index) => {
    const answer = result?.answers?.[index]?.trim();
    return answer ? [`${question}\n${answer}`] : [];
  });
  const open = (task.questions ?? []).filter((_, index) => !result?.answers?.[index]?.trim());
  const note = result?.note?.trim();
  const said = [...answers, ...(note ? [`Note: ${note}`] : [])];
  switch (task.state) {
    case "done":
      return [
        `[Task done · ${about}]`,
        ...said,
        ...(open.length ? [`Not answered: ${open.join(" ")}`] : []),
        `The user did their part. Check that it holds (${task.doneWhen}), then carry on with the rest.`,
      ].join("\n\n");
    case "handed-back":
      return [
        `[Task handed back · ${about}]`,
        ...(result?.reason ? [REASONS[result.reason]] : []),
        ...said,
        "Take it further yourself. Give it back with t3_user_task_give and this taskId only if something changed, or end it with t3_user_task_withdraw.",
      ].join("\n\n");
    case "dropped":
      return `[Task dropped · ${about}]\n\nThe user will not do this. Do not bring it back unless they ask.`;
    default:
      return `[Task reopened · ${about}]\n\nThe user took back what they said about it. It is on their list again, so wait for them.`;
  }
}
