// fork: agent-messages. The app state the feed's test reads, kept in memory.
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

const registry = AtomRegistry.make();
const preferencesAtom = Atom.make({}).pipe(Atom.keepAlive);
const nothingAtom = Atom.make(null);

export const atomRegistryModule = { appAtomRegistry: registry };
export const preferencesModule = {
  mobilePreferencesAtom: Atom.make((get) => AsyncResult.success(get(preferencesAtom))),
  saveMobilePreferences: {
    label: "save",
    run: (at: AtomRegistry.AtomRegistry, patch: object) =>
      Effect.sync(() => at.set(preferencesAtom, { ...at.get(preferencesAtom), ...patch })),
  },
};
export const threadsModule = {
  environmentThreadShells: { threadShellAtom: () => nothingAtom },
  threadEnvironment: {},
};
export const forkBotsModule = { forkBotOf: () => nothingAtom };
export const threadEntitiesModule = {
  useEnvironmentPreviewTunnelOff: () => false,
  useProject: () => null,
  useQuietThreadShell: () => null,
  // Only T3's own row for these messages asks for it, which the test then finds in their place.
  useQuietThreadShellSelector: () => null,
};
