// fork: agent-messages. Which messages an open thread shows, for its header, its feed and the palette.
import { useAtomValue } from "@effect/atom-react";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type {
  ForkAgentFilter,
  ForkAgentPeer,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Equal from "effect/Equal";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { useMemo } from "react";
import { Platform } from "react-native";

import { botSymbol } from "../features/threads/forkBotPlatform";
import { FORK_EVERYTHING, type ForkAgentPeers } from "../features/threads/forkAgentFeedRows";
import { appAtomRegistry } from "./atom-registry";
import { forkBotOf } from "./forkBots";
import { mobilePreferencesAtom, saveMobilePreferences } from "./preferences";
import { environmentThreadShells } from "./threads";

const JUST_ME: ForkAgentFilter = { show: "me" };
const NO_PEERS: ForkAgentPeers = [];

/** Picked for a thread while it is open. Null follows what the device remembers. */
const pickedAtom = Atom.family((_threadKey: string) => Atom.make<ForkAgentFilter | null>(null));

/** Who the loaded part of an open thread talks to. Its feed sets it. */
export const forkAgentPeersAtom = Atom.family((_threadKey: string) => Atom.make(NO_PEERS));

const justMeAtom = Atom.make((get) => {
  const preferences = get(mobilePreferencesAtom);
  return AsyncResult.isSuccess(preferences) && preferences.value.forkJustMe === true;
});

export const forkAgentFilterAtom = Atom.family((threadKey: string) =>
  Atom.make((get) => get(pickedAtom(threadKey)) ?? (get(justMeAtom) ? JUST_ME : FORK_EVERYTHING)),
);

/** Just me and Everything hold for every thread on this device, an agent only for this one. */
export function pickForkAgentFilter(threadKey: string, filter: ForkAgentFilter) {
  if (filter.show !== "agents")
    void runAtomCommand(appAtomRegistry, saveMobilePreferences, {
      forkJustMe: filter.show === "me",
    });
  appAtomRegistry.set(pickedAtom(threadKey), filter.show === "agents" ? filter : null);
}

/** Shows all of this thread while it is open, to reach a message its filter left out. */
export const showAllInThread = (threadKey: string) =>
  appAtomRegistry.set(pickedAtom(threadKey), FORK_EVERYTHING);

const titleOf = (get: Atom.AtomContext, peer: ForkAgentPeer) =>
  (peer.ref && get(environmentThreadShells.threadShellAtom(peer.ref))?.title.trim()) || peer.title;

/** Each agent's title now, else the one it wrote under, else null. */
export function useForkAgentTitles(peers: readonly ForkAgentPeer[]): ReadonlyArray<string | null> {
  const titlesAtom = useMemo(
    () =>
      Atom.make((get) => peers.map((peer) => titleOf(get, peer))).pipe(
        Atom.withEquality(Equal.equals),
      ),
    [peers],
  );
  return useAtomValue(titlesAtom);
}

export interface ForkAgentChoice {
  readonly key: string;
  readonly title: string | null;
  readonly count: number;
  /** A bot's own symbol. A native menu can't draw a project's picture. */
  readonly symbol: string;
}

/** What a thread's filter offers, the busiest agent first. */
export const forkAgentChoicesAtom = Atom.family((threadKey: string) =>
  Atom.make((get) =>
    get(forkAgentPeersAtom(threadKey)).map(({ peer, count }): ForkAgentChoice => {
      const shell = peer.ref && get(environmentThreadShells.threadShellAtom(peer.ref));
      const bot = shell?.botId
        ? get(forkBotOf({ environmentId: shell.environmentId, botId: shell.botId }))
        : null;
      const name = bot ? botSymbol(bot.icon) : null;
      const symbol = name === null || typeof name === "string" ? name : name.ios;
      return {
        key: peer.key,
        title: titleOf(get, peer),
        count,
        symbol:
          symbol === null || (symbol === "robot" && Platform.OS === "ios")
            ? "bubble.left.and.bubble.right"
            : symbol,
      };
    }),
  ).pipe(Atom.withEquality(Equal.equals)),
);

export interface ForkThreadRef {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}
