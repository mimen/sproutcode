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
  const outcome = task.outcomes?.find(({ label }) => label === result?.outcome);
  const asked = [
    ...(task.questions ?? []).map((question, index) => ({
      question,
      answer: result?.answers?.[index]?.trim(),
    })),
    ...(outcome?.questions ?? []).map(({ id, question }) => ({
      question,
      answer: result?.fields?.[id],
    })),
  ];
  const answers = asked.flatMap(({ question, answer }) =>
    answer ? [`${question}\n${answer}`] : [],
  );
  const open = asked.flatMap(({ question, answer }) => (answer ? [] : [question]));
  const note = result?.note?.trim();
  const said = [
    ...(outcome ? [`Outcome: ${outcome.label}`] : []),
    ...answers,
    ...(note ? [`Note: ${note}`] : []),
  ];
  switch (task.state) {
    case "done":
      return [
        `[Task done · ${about}]`,
        ...said,
        ...(open.length ? [`Not answered: ${open.join(" ")}`] : []),
        outcome?.confirms
          ? "Nothing was paid. Ask the payee to confirm the change through a contact you already had, never one from the message that brought it. Then give the payment again, with what they said."
          : outcome
            ? "The user is finished with it. Decide what follows from that outcome and carry on."
            : `The user did their part. Check that it holds (${task.doneWhen}), then carry on with the rest.`,
      ].join("\n\n");
    case "handed-back":
      return [
        `[Task handed back · ${about}]`,
        ...(result?.reason ? [REASONS[result.reason]] : []),
        ...said,
        "Take it further yourself. Give it back with t3_user_task_give and this taskId only if something changed, or end it with t3_user_task_withdraw.",
      ].join("\n\n");
    case "dropped":
      return [
        `[Task dropped · ${about}]`,
        ...said,
        "The user will not do this. Do not bring it back unless they ask.",
      ].join("\n\n");
    default:
      if (result)
        return [
          `[About your task · ${about}]`,
          ...(note ? [note] : []),
          "The user wrote this without finishing the task. It stays on their page, marked as waiting for you. Do what it asks, then give the task again with t3_user_task_give, this taskId and version, rewritten so that it answers them by itself. If it is no longer needed, end it with t3_user_task_withdraw.",
        ].join("\n\n");
      return `[Task reopened · ${about}]\n\nThe user took back what they said about it. It is on their list again, so wait for them.`;
  }
}
