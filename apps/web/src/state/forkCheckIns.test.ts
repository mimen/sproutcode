import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { createForkCheckInQueue } from "./forkCheckIns";

it("fills three slots across batches, skips busy threads and waits for actual run completion", async () => {
  const failures: number[] = [];
  const env = EnvironmentId.make("host");
  const remote = EnvironmentId.make("remote");
  const live = Atom.make(new Set([env, remote]));
  const row = Atom.family((_id: string) => Atom.make<EnvironmentThreadShell | null>(null));

  function setRow(name: string, status = "completed", run = "initial") {
    const thread = {
      environmentId: name === "a" ? remote : env,
      id: ThreadId.make(name),
      botId: name,
      archivedAt: null,
      deletedAt: null,
      latestRun: { status, runId: run },
      runtime: status === "queued" ? null : { status },
    } as EnvironmentThreadShell;
    appAtomRegistry.set(row(name), thread);
    return thread;
  }

  const enqueueForkCheckIns = createForkCheckInQueue(
    live,
    (ref) => row(ref.threadId),
    (failed) => failures.push(failed),
  );
  const started: string[] = [];
  const start = (thread: EnvironmentThreadShell) => {
    started.push(thread.id);
    return Promise.resolve(thread.id !== "rejected");
  };
  const busy = setRow("busy", "running");
  const a = setRow("a");
  const b = setRow("b");
  const c = setRow("c");
  const d = setRow("d");
  enqueueForkCheckIns([busy, a, b, c], start);
  enqueueForkCheckIns([a, busy, setRow("rejected"), d], start);
  await vi.waitFor(() => expect(started).toEqual(["a", "b", "c"]));
  setRow("a", "running", "here");
  setRow("b", "queued", "here");
  enqueueForkCheckIns([a, b, c, d], start);
  appAtomRegistry.set(live, new Set([env]));
  appAtomRegistry.set(row("a"), null);
  setRow("busy");
  setRow("c", "completed", "here");
  await vi.waitFor(() => expect(started).toEqual(["a", "b", "c", "busy"]));
  setRow("a", "preparing", "here");
  appAtomRegistry.set(live, new Set([env, remote]));
  setRow("b", "interrupted", "here");
  await vi.waitFor(() => expect(started).toEqual(["a", "b", "c", "busy", "rejected", "d"]));
  expect(failures).toEqual([1]);
  for (const name of ["a", "busy", "d"]) setRow(name, "completed", "here");
  enqueueForkCheckIns([setRow("e"), setRow("f"), setRow("g")], start);
  await vi.waitFor(() => expect(started.slice(-3)).toEqual(["e", "f", "g"]));
  for (const name of ["e", "f", "g"]) setRow(name, "completed", "here");
});

it("lets free subscriptions run while limited bots wait without exceeding three held bots", async () => {
  const env = EnvironmentId.make("host");
  const claude = ProviderInstanceId.make("claudeAgent");
  const codex = ProviderInstanceId.make("codex");
  const live = Atom.make(new Set([env]));
  const row = Atom.family((_id: string) => Atom.make<EnvironmentThreadShell | null>(null));

  function setBot(
    name: string,
    instanceId: ProviderInstanceId,
    extra: Partial<EnvironmentThreadShell> = {},
  ) {
    const thread = {
      environmentId: env,
      id: ThreadId.make(name),
      botId: name,
      archivedAt: null,
      deletedAt: null,
      modelSelection: { instanceId, model: "default" },
      latestRun: { status: "completed", runId: "initial" },
      runtime: { status: "completed" },
      ...extra,
    } as EnvironmentThreadShell;
    appAtomRegistry.set(row(name), thread);
    return thread;
  }

  const enqueue = createForkCheckInQueue(
    live,
    (ref) => row(ref.threadId),
    () => {},
  );
  const started: string[] = [];
  const start = (thread: EnvironmentThreadShell) => {
    started.push(thread.id);
    return Promise.resolve(true);
  };

  const limited = ["lim-1", "lim-2", "lim-3", "lim-4", "lim-5"].map((id) => setBot(id, claude));
  const free = ["free-1", "free-2"].map((id) => setBot(id, codex));
  enqueue([...limited, ...free], start);

  await vi.waitFor(() => expect(started).toEqual(["lim-1", "lim-2", "lim-3"]));

  // All three accepted Claude bots hit a subscription hold (on: null).
  const hold = {
    home: { instanceId: claude, model: "default" },
    homeName: "Claude",
    on: null,
    resetAt: "2026-12-25T10:00:00.000Z",
    since: "2026-12-25T09:00:00.000Z",
  };
  for (const id of ["lim-1", "lim-2", "lim-3"]) {
    setBot(id, claude, {
      latestRun: { status: "queued", runId: "here" } as EnvironmentThreadShell["latestRun"],
      runtime: null,
      botLimit: hold,
    });
  }

  // Free Codex bots now start, while lim-4 and lim-5 stay paused on the held Claude subscription.
  await vi.waitFor(() => expect(started).toEqual(["lim-1", "lim-2", "lim-3", "free-1", "free-2"]));
  expect(started).not.toContain("lim-4");
  expect(started).not.toContain("lim-5");
});
