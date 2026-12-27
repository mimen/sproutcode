import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stream from "effect/Stream";

import { baseSshArgs, controlMasterArgs, runSshCommand } from "./command.ts";

it("caps password prompts at 1 and quotes ControlPath containing spaces (W4, W11)", () => {
  const base = baseSshArgs({
    alias: "example.com",
    hostname: "example.com",
    username: null,
    port: null,
  });
  assert.isTrue(base.includes("NumberOfPasswordPrompts=1"));

  const master = controlMasterArgs("/tmp/my path/ssh.sock");
  assert.isTrue(master.includes('ControlPath="/tmp/my path/ssh.sock"'));
});

it.effect(
  "appends ClearAllForwardings=yes after preHostArgs so commands ignore user forwards while -O cancel overrides with =no (W2)",
  () =>
    Effect.gen(function* () {
      const captured: Array<ReadonlyArray<string>> = [];
      const spawner = ChildProcessSpawner.make((command) =>
        Effect.sync(() => {
          if (command._tag === "StandardCommand") captured.push(command.args.map(String));
          return ChildProcessSpawner.makeHandle({
            pid: ChildProcessSpawner.ProcessId(1),
            stdout: Stream.empty,
            stderr: Stream.empty,
            all: Stream.empty,
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
            exitStatus: Effect.succeed({
              _tag: "Exited",
              code: ChildProcessSpawner.ExitCode(0),
            }),
            isRunning: Effect.succeed(false),
            kill: () => Effect.void,
            stdin: null as never,
            unref: Effect.succeed(Effect.void),
            getInputFd: () => null as never,
            getOutputFd: () => Stream.empty,
          });
        }),
      );

      const layer = Layer.mergeAll(
        Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner),
        FileSystem.layerNoop({}),
        Path.layer,
      );

      const target = { alias: "example.com", hostname: "example.com", username: null, port: null };
      yield* runSshCommand(target, { remoteCommandArgs: ["echo", "ok"] }).pipe(
        Effect.provide(layer),
      );
      yield* runSshCommand(target, {
        preHostArgs: ["-o", "ClearAllForwardings=no", "-O", "cancel"],
      }).pipe(Effect.provide(layer));

      const plain = captured[0] ?? [];
      assert.isTrue(plain.includes("ClearAllForwardings=yes"));

      const cancel = captured[1] ?? [];
      const noIdx = cancel.indexOf("ClearAllForwardings=no");
      const yesIdx = cancel.indexOf("ClearAllForwardings=yes");
      assert.isTrue(noIdx !== -1 && yesIdx !== -1 && noIdx < yesIdx);
    }),
);
