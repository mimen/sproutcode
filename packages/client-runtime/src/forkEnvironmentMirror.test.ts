import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Option from "effect/Option";
import { PrimaryConnectionTarget } from "./connection/model.ts";
import { createEnvironmentSummaryAtoms } from "./state/presentation.ts";
import { m5, mini, mirrorEnvironments } from "./forkEnvironmentMirror.ts";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

const laptop = EnvironmentId.make("laptop");
const desktop = EnvironmentId.make("desktop");
const vm = EnvironmentId.make("vm");

function phone() {
  const saved = new Set([mini, m5, laptop]);
  const requests: EnvironmentId[] = [];
  let cache: string | null = null;
  return {
    saved,
    requests,
    sync: (source: EnvironmentId, links: EnvironmentId[], succeeds = true) =>
      mirrorEnvironments({
        source,
        links,
        load: async () => cache,
        save: async (value) => {
          cache = value;
        },
        has: (id) => saved.has(id),
        active: () => true,
        pair: async (id) => {
          requests.push(id);
          if (succeeds) saved.add(id);
          return succeeds;
        },
      }),
  };
}

it("lets only Mini introduce machines and lets M5 finish a failed pairing after Mini goes offline", async () => {
  const device = phone();
  await device.sync(m5, [mini, desktop, vm]);
  await device.sync(vm, [desktop]);
  expect(device.requests).toEqual([]);
  await device.sync(mini, [laptop, m5, desktop, desktop], false);
  expect(device.requests).toEqual([desktop]);
  await device.sync(m5, [mini, laptop, desktop, vm]);
  expect(device.requests).toEqual([desktop, desktop]);
  expect(device.saved.has(desktop)).toBe(true);
  await device.sync(mini, [laptop, m5, desktop, vm]);
  expect(device.requests).toEqual([desktop, desktop, vm]);
});

it("respects removals on either side and leaves independent pairings alone", async () => {
  const device = phone();
  await device.sync(mini, [laptop, desktop], false);
  device.saved.delete(laptop);
  await device.sync(mini, [laptop]);
  await device.sync(m5, [desktop, laptop]);
  expect(device.requests).toEqual([desktop]);
  expect(device.saved).toEqual(new Set([mini, m5]));
});

it("switches to M5 when Mini disconnects and ignores unrelated connections", () => {
  const registry = AtomRegistry.make();
  const connected = Atom.make([m5, mini]);
  const entries = new Map(
    [desktop, m5, mini].map(
      (environmentId) =>
        [
          environmentId,
          {
            enabled: true,
            profile: Option.none<never>(),
            target: new PrimaryConnectionTarget({
              environmentId,
              label: environmentId,
              httpBaseUrl: "https://example.test",
              wsBaseUrl: "wss://example.test",
            }),
          },
        ] as const,
    ),
  );
  const { mirrorHostAtom } = createEnvironmentSummaryAtoms({
    catalogValueAtom: Atom.make({ isReady: true, entries }),
    presentationAtom: (id) =>
      Atom.make((get) => {
        const entry = entries.get(id);
        return entry
          ? {
              entry,
              serverConfig: null,
              refusedRouteIds: [],
              connection: {
                phase: get(connected).includes(id)
                  ? ("connected" as const)
                  : ("connecting" as const),
                error: null,
                traceId: null,
              },
            }
          : null;
      }),
  });
  expect(mirrorHostAtom && registry.get(mirrorHostAtom)).toBe(mini);
  const hosts: Array<EnvironmentId | null> = [];
  const stop = registry.subscribe(mirrorHostAtom, (host) => hosts.push(host), { immediate: true });
  try {
    registry.set(connected, [desktop, m5, mini]);
    registry.set(connected, [desktop, m5]);
    registry.set(connected, [desktop]);
    registry.set(connected, [mini]);
    expect(hosts).toEqual([mini, m5, null, mini]);
  } finally {
    stop();
    registry.dispose();
  }
});

it("stops when the phone leaves the foreground or changes hosts", async () => {
  const requests: EnvironmentId[] = [];
  await mirrorEnvironments({
    source: mini,
    links: [laptop, desktop],
    load: async () => null,
    save: async () => {},
    has: () => false,
    active: () => requests.length === 0,
    pair: async (id) => {
      requests.push(id);
      return true;
    },
  });
  expect(requests).toEqual([laptop]);
});
