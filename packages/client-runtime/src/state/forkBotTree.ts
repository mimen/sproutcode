import type { ForkBot } from "@t3tools/contracts/forkBots";

/** The bot and every bot under it: a group's lead stands for the whole group. */
export function forkBotTeam(
  bots: readonly Pick<ForkBot, "id" | "group" | "lead" | "parent">[],
  id: string,
): ReadonlySet<string> {
  const bot = bots.find((entry) => entry.id === id);
  if (bot?.lead && bot.group)
    return new Set(bots.flatMap((entry) => (entry.group === bot.group ? [entry.id] : [])));
  const team = new Set([id]);
  // A set visits what is added while it is walked, so this reaches every depth.
  for (const above of team)
    for (const entry of bots) if (entry.parent === above) team.add(entry.id);
  return team;
}
