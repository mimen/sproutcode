/** The bytes this fork's instructions and tools add to upstream's `agentContextBudget.json`, which stays as upstream wrote it. */
const FORK_BYTES = {
  claudeSystemAppendBytes: 1326,
  codexAdditionalContextBytes: 1324,
  mcpToolListJsonBytes: 30040,
};

export const withForkBytes = (upstream: typeof FORK_BYTES): typeof FORK_BYTES => ({
  claudeSystemAppendBytes: upstream.claudeSystemAppendBytes + FORK_BYTES.claudeSystemAppendBytes,
  codexAdditionalContextBytes:
    upstream.codexAdditionalContextBytes + FORK_BYTES.codexAdditionalContextBytes,
  mcpToolListJsonBytes: upstream.mcpToolListJsonBytes + FORK_BYTES.mcpToolListJsonBytes,
});
