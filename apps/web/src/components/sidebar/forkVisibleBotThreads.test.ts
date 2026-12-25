import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import type { SidebarListItem } from "../Sidebar.logic";
import { forkVisibleBotThreads } from "./forkVisibleBotThreads";

const env = EnvironmentId.make("env-1");
const makeThread = (id: string) =>
  ({ environmentId: env, id: ThreadId.make(id) }) as EnvironmentThreadShell;

describe("forkVisibleBotThreads", () => {
  it("drops folded bot chats from sidebar order while keeping the active folded route", () => {
    const visibleBot = makeThread("bot-visible");
    const foldedBot = makeThread("bot-folded");
    const activeFoldedBot = makeThread("bot-active");
    const activeKey = scopedThreadKey(scopeThreadRef(env, activeFoldedBot.id));
    const listItems: readonly SidebarListItem[] = [
      {
        kind: "thread",
        key: scopedThreadKey(scopeThreadRef(env, visibleBot.id)),
        section: "bots",
      },
    ];

    expect(
      forkVisibleBotThreads([visibleBot, foldedBot, activeFoldedBot], listItems, activeKey).map(
        (thread) => thread.id,
      ),
    ).toEqual([visibleBot.id, activeFoldedBot.id]);

    expect(
      forkVisibleBotThreads([visibleBot, foldedBot, activeFoldedBot], listItems, null).map(
        (thread) => thread.id,
      ),
    ).toEqual([visibleBot.id]);
  });
});
