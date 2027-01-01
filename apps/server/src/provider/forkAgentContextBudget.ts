/** The bytes this fork's instructions and tools add to upstream's `agentContextBudget.json`, which stays as upstream wrote it. */
const FORK_BYTES = {
  claudeSystemAppendBytes: 1482,
  codexAdditionalContextBytes: 1480,
  // 2710 of these are `t3_user_task_schedule`, which only the scheduler bot is shown.
  mcpToolListJsonBytes: 37635,
};

export const withForkBytes = (upstream: typeof FORK_BYTES): typeof FORK_BYTES => ({
  claudeSystemAppendBytes: upstream.claudeSystemAppendBytes + FORK_BYTES.claudeSystemAppendBytes,
  codexAdditionalContextBytes:
    upstream.codexAdditionalContextBytes + FORK_BYTES.codexAdditionalContextBytes,
  mcpToolListJsonBytes: upstream.mcpToolListJsonBytes + FORK_BYTES.mcpToolListJsonBytes,
});
