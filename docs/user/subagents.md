# Subagents and delegation

For parallel edits, ask the agent to delegate each task in a separate Git worktree. **Uncommitted edits stay behind.** Without isolation, agents can edit the same files.

- **Same project**. The worktree starts at the parent thread's commit. Commit any required edits first.
- **Another project on the same machine**. The task runs in that project's folder, or in a worktree from its default branch. Moving the parent to another project leaves the task where it is. Deleting the parent or removing its project also deletes the task.
- **[Linked machine](./remote-access.md#link-another-environment)**. The worktree uses the target project's remote default branch when available. If it needs changes from your feature branch, give the agent a patch or a commit it can fetch.

Use `@` to suggest another model. A delegated agent can't exceed the parent's [permissions](./permission-modes.md).

Expand the work duration or tap the mobile agent count. Open a delegated thread to send instructions or approve work. Provider-native agents are read-only here. Message their parent instead.

Stopping the parent also stops delegated work. Finish or cancel it before archiving. Ask the parent to [watch PRs](./source-control.md#linked-pull-requests-and-watching).

## Messages between agents

Agents in different threads can write to each other. Each message is one line with the other agent's name. Open it in place, or choose the name to read the whole exchange as one chat. **Show in thread** goes back to that message, and `Esc` closes the exchange.

On web and desktop, choose what a thread shows at the top of it. On a phone, tap the title and open **Show messages**. The choice appears once agents have written in the thread.

- **Everything** shows all messages.
- **Just me** shows your own exchange with the agent. What agents said in between becomes one line that you can open. This device remembers it for every thread.
- **Agents** shows only what agents sent each other, for all of them or for one. It resets when you leave the thread.

Questions, approvals and errors that need you stay visible in each of them.
