// fork: agent-messages. The filter in a thread's title menu and in the command palette.
import { useAtomValue } from "@effect/atom-react";
import type { ForkAgentFilter } from "@t3tools/client-runtime/work-log/fork-agent-messages";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { part, plural, useGT } from "gt-react-native";
import { useMemo } from "react";
import { Platform } from "react-native";

import type { AppBarMenuItem, AppBarProps } from "../../components/ui/AppBar.types";
import { scopedThreadKey } from "../../lib/scopedEntities";
import {
  forkAgentChoicesAtom,
  forkAgentFilterAtom,
  pickForkAgentFilter,
} from "../../state/fork-agent-filter";

function useForkAgentFilter(threadKey: string) {
  const gt = useGT();
  const filter = useAtomValue(forkAgentFilterAtom(threadKey));
  const agents = useAtomValue(forkAgentChoicesAtom(threadKey));
  // Just me is remembered for every thread, so a thread without agents has nothing to say about it.
  const offered = agents.length > 0 || filter.show === "agents";
  const only =
    filter.show === "agents" && filter.only !== null
      ? (agents.find(({ key }) => key === filter.only)?.title ?? gt`Agent`)
      : null;
  const label =
    filter.show === "me" ? gt`Just me` : filter.show === "agents" ? (only ?? gt`Agents`) : null;
  return { filter, agents, offered, label };
}

/** The title menu's filter, and the header line that says which one is on. */
export function useForkAgentFilterMenu(
  thread: { readonly environmentId: string; readonly threadId: string },
  subtitle: string,
): {
  readonly items: ReadonlyArray<AppBarMenuItem>;
  readonly bar: Partial<Pick<AppBarProps, "subtitle" | "subtitleAccent">>;
} {
  const gt = useGT();
  const threadKey = scopedThreadKey(
    EnvironmentId.make(thread.environmentId),
    ThreadId.make(thread.threadId),
  );
  const { filter, agents, offered, label } = useForkAgentFilter(threadKey);
  if (!offered) return { items: [], bar: {} };
  const choice = (
    id: string,
    title: string,
    icon: string,
    to: ForkAgentFilter,
    count?: number,
  ): AppBarMenuItem => {
    const selected =
      to.show === filter.show &&
      (to.show !== "agents" || filter.show !== "agents" || to.only === filter.only);
    return {
      id,
      title,
      icon,
      ...(count === undefined
        ? {}
        : {
            subtitle: gt`${plural({ count }, { one: part`${{ count }} message`, other: part`${{ count }} messages` })}`,
          }),
      // Android's menu marks `selected`. iOS hands a title menu's items to react-native-screens, which
      // reads `state` and stops a development build on a key it does not know.
      ...(selected ? (Platform.OS === "ios" ? { state: "on" } : { selected: true }) : {}),
      onPress: () => pickForkAgentFilter(threadKey, to),
    };
  };
  const total = agents.reduce((sum, { count }) => sum + count, 0);
  return {
    items: [
      {
        // Android keeps an open menu's items until an id changes, and with them the old mark.
        id: `fork-agent-filter:${filter.show}:${filter.show === "agents" ? filter.only : ""}`,
        title: gt`Show messages`,
        icon: "line.3.horizontal.decrease.circle",
        items: [
          choice("fork-everything", gt`Everything`, "text.bubble.fill", { show: "everything" }),
          choice("fork-just-me", gt`Just me`, "person", { show: "me" }),
          choice(
            "fork-agents",
            gt`Agents`,
            "bubble.left.and.bubble.right",
            { show: "agents", only: null },
            total,
          ),
          ...agents.map(({ key, title, count, symbol }) =>
            choice(
              `fork-agent:${key}`,
              title ?? gt`Agent`,
              symbol,
              { show: "agents", only: key },
              count,
            ),
          ),
        ],
      },
    ],
    bar: label
      ? { subtitle: [label, subtitle].filter(Boolean).join(", "), subtitleAccent: true }
      : {},
  };
}

/** The palette's icons for them, by key. */
export const FORK_AGENT_FILTER_ICONS = {
  "fork-agent-filter:everything": "text.bubble.fill",
  "fork-agent-filter:me": "person",
  "fork-agent-filter:agents": "bubble.left.and.bubble.right",
} as const;

/** The filters that are not on, for the thread the palette opened over. */
export function useForkAgentPaletteItems(
  thread: { readonly environmentId: EnvironmentId; readonly id: ThreadId } | null | undefined,
) {
  const gt = useGT();
  const threadKey = thread ? scopedThreadKey(thread.environmentId, thread.id) : "";
  const { filter, offered } = useForkAgentFilter(threadKey);
  const { show } = filter;
  return useMemo(() => {
    if (!offered) return [];
    const choices: { title: string; to: ForkAgentFilter }[] = [
      { title: gt`Show everything in this thread`, to: { show: "everything" } },
      { title: gt`Show just me in this thread`, to: { show: "me" } },
      { title: gt`Show agents in this thread`, to: { show: "agents", only: null } },
    ];
    return choices
      .filter(({ to }) => to.show !== show)
      .map(({ title, to }) => ({
        key: `fork-agent-filter:${to.show}`,
        kind: "action" as const,
        title,
        searchTerms: ["filter", "messages", "agents", "just me", "everything"],
        run: () => pickForkAgentFilter(threadKey, to),
      }));
  }, [gt, offered, show, threadKey]);
}
