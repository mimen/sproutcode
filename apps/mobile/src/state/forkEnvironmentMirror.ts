import { mirrorEnvironments } from "@t3tools/client-runtime/fork-environment-mirror";
import { connectLinkedEnvironment } from "@t3tools/client-runtime/linked-thread";
import { executeAtomQuery, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { AppState } from "react-native";

import { environmentCatalog } from "../connection/catalog";
import { connectPairingUrl, reachesEnvironment } from "../connection/onboarding";
import { buildPairingUrl } from "../features/connection/pairing";
import { runtime } from "../lib/runtime";
import { MobileSecureStorage } from "../persistence/mobile-secure-storage";
import { appAtomRegistry as registry } from "./atom-registry";
import { peerLinkEnvironment } from "./peerLinks";
import { mirrorHostAtom } from "./presentation";

const key = "fork.environment-mirror.v1";
const quiet = { reportFailure: false, reportDefect: false };

function currentHost() {
  if (AppState.currentState !== "active") return null;
  return registry.get(mirrorHostAtom);
}

async function sync(source: EnvironmentId, active: () => boolean) {
  const catalog = () => registry.get(environmentCatalog.catalogValueAtom);
  if (!catalog().isReady || !registry.get(peerLinkEnvironment.pairClient.permissionAtom(source)))
    return;
  const names = peerLinkEnvironment.names({ environmentId: source, input: {} });
  const result = await executeAtomQuery(registry, names, { ...quiet, refresh: true });
  if (result._tag !== "Success" || !active()) return;
  const storage = await runtime.runPromise(MobileSecureStorage);
  const has = (id: EnvironmentId) => catalog().entries.has(id);
  await mirrorEnvironments({
    source,
    active,
    has,
    links: result.value.links.map((link) => link.environmentId),
    load: () => runtime.runPromise(storage.getItem(key)),
    save: (value) => runtime.runPromise(storage.setItem(key, value)),
    pair: async (environmentId) => {
      const outcome = await connectLinkedEnvironment({
        label: environmentId,
        requestPairing: async () => {
          const request = await runAtomCommand(
            registry,
            peerLinkEnvironment.pairClient,
            { environmentId: source, input: { environmentId } },
            quiet,
          );
          return request._tag === "Success" &&
            request.value.type === "credential" &&
            request.value.environmentId === environmentId &&
            active()
            ? request.value
            : null;
        },
        reaches: async (host) => {
          const probe = await runAtomCommand(
            registry,
            reachesEnvironment,
            { host, environmentId },
            quiet,
          );
          return probe._tag === "Success" && probe.value;
        },
        pair: async ({ host, pairingCode }) => {
          if (!active() || has(environmentId)) return false;
          const paired = await runAtomCommand(
            registry,
            connectPairingUrl,
            {
              pairingUrl: buildPairingUrl(host, pairingCode),
              expectedEnvironmentId: environmentId,
            },
            quiet,
          );
          return paired._tag === "Success";
        },
      });
      return outcome.type === "connected";
    },
  });
}

export function installEnvironmentMirror() {
  let disposed = false;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule() {
    clearTimeout(timer);
    if (!disposed && !running && currentHost()) timer = setTimeout(run, 1000);
  }
  function run() {
    const source = currentHost();
    if (!source || disposed) return;
    running = true;
    void sync(source, () => !disposed && source === currentHost())
      .catch(() => console.warn("Environment sync unavailable. Will retry while active."))
      .finally(() => {
        running = false;
        if (disposed) return;
        if (currentHost() !== source) schedule();
        else timer = setTimeout(run, 5 * 60_000);
      });
  }
  const unsubscribe = registry.subscribe(mirrorHostAtom, schedule, {
    immediate: true,
  });
  const listener = AppState.addEventListener("change", schedule);
  return () => {
    disposed = true;
    clearTimeout(timer);
    unsubscribe();
    listener.remove();
  };
}
