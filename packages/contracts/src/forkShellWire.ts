/** How the fork's own thread fields travel in a compact shell, spread into upstream's policy. */
export const FORK_SHELL_WIRE_POLICY = {
  latestRunAgentSent: "keep",
  inboxStamp: "keep",
  botId: "keep",
  botDeprioritized: "keep",
  botReport: "keep",
  botReply: "keep",
  botChatAt: "keep",
  botLimit: "keep",
  ownerBotThreadId: "keep",
  coOwnerBotThreadIds: "keep",
  titleCheck: "keep",
  forkShown: "keep",
} as const;
