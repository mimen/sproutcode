export const forkBotShellWirePolicy = {
  latestRunAgentSent: "keep", // fork: bots
  botId: "keep", // fork: bots
  botReport: "keep", // fork: bots
  botReply: "keep", // fork: bots
  botChatAt: "keep", // fork: bots
  botLimit: "keep", // fork: bots
  ownerBotThreadId: "keep", // fork: bots
  coOwnerBotThreadIds: "keep", // fork: collab
} as const;
