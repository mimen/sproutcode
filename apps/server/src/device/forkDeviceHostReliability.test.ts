import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";
import * as TestClock from "effect/testing/TestClock";

import * as ServerSettings from "../serverSettings.ts";
import { releaseAgentDeviceSession } from "./AgentDeviceTarget.ts";
import type * as DeviceHost from "./DeviceHost.ts";
import { makeDeviceHubOperations } from "./DeviceHubOperations.ts";
import * as DeviceService from "./DeviceService.ts";
import { forkMakeHubRespawner } from "./forkDeviceHostReliability.ts";

it.effect(
  "a slow SSH host does not block readiness on a healthy host and stops cleanly if replaced mid-flight (U5)",
  () =>
    Effect.gen(function* () {
      const http = HttpClient.make((request) =>
        Effect.succeed(
          HttpClientResponse.fromWeb(request, Response.json({ simulators: [], emulators: [] })),
        ),
      );
      const slowStarted = yield* Deferred.make<void>();
      const slowFinish = yield* Deferred.make<void>();
      let slowStopped = 0;

      const makeHost = (id: string, slow: boolean): DeviceHost.DeviceHost["Service"] => {
        const run = () => Effect.succeed({ stdout: "", stderr: "", code: 0 });
        const ready: DeviceHost.DeviceHostAgentReady = {
          nodePath: process.execPath,
          hub: { origin: `http://${id}` },
          devices: makeDeviceHubOperations({
            hostId: id,
            origin: `http://${id}`,
            http,
            run,
            platformAvailable: () => Effect.succeed(true),
          }),
          agentDevice: { baseUrl: `http://${id}`, token: "test", entryPath: "/agent-device" },
          releaseAgentSession: releaseAgentDeviceSession(http, {
            baseUrl: `http://${id}`,
            token: "test",
          }),
          run,
          helpers: { serveSimAxSettings: null, serveSimCli: null },
        };
        return {
          id,
          label: id,
          summary: Effect.succeed({
            id,
            label: id,
            kind: slow ? "ssh" : "local",
            hubInstalled: true,
            agentDeviceInstalled: true,
            platforms: [{ platform: "android", available: true }],
          }),
          platformAvailability: (platform) => Effect.succeed({ platform, available: true }),
          ensureReady: () =>
            slow
              ? Deferred.succeed(slowStarted, undefined).pipe(
                  Effect.andThen(Deferred.await(slowFinish)),
                  Effect.as(ready),
                )
              : Effect.succeed(ready),
          ensureAgentReady: () => Effect.succeed(ready),
          current: Effect.succeed(ready),
          stopAgent: Effect.void,
          stop: Effect.sync(() => {
            if (slow) slowStopped += 1;
          }),
        };
      };

      const hosts = new Map<string, DeviceHost.DeviceHost["Service"]>([
        ["fast", makeHost("fast", false)],
        ["slow", makeHost("slow", true)],
      ]);
      const service = yield* DeviceService.makeWithHosts(hosts).pipe(
        Effect.provide(NodeCrypto.layer),
      );

      const slowFiber = yield* service.readiness("slow").pipe(Effect.result, Effect.forkChild);
      yield* Deferred.await(slowStarted);

      // Healthy host completes while slow SSH host is still blocked in ensureReady.
      const fastReady = yield* service.readiness("fast");
      assert.strictEqual(fastReady.hostId, "fast");

      // Removing the slow host while ensureReady is mid-flight stops the orphaned hub.
      hosts.delete("slow");
      yield* service.refreshHosts;
      yield* Deferred.succeed(slowFinish, undefined);
      const slowResult = yield* Fiber.join(slowFiber);
      assert.strictEqual(slowResult._tag, "Failure");
      assert.strictEqual(slowStopped, 1);
      assert.isUndefined((yield* service.state).hostStatuses.slow);
    }).pipe(
      Effect.provide(
        ServerSettings.layerTest({
          enableDeviceSupport: true,
          enableAgentDeviceAccess: true,
        }),
      ),
    ),
);

it.effect(
  "keeps retrying hub respawn with backoff after a transient failure and releases lock between tries (U10)",
  () =>
    Effect.gen(function* () {
      const startLock = yield* Semaphore.make(1);
      const deadHub = { child: { pid: 100 } };
      const runningRef = yield* Ref.make<{
        readonly hub: { readonly child: { readonly pid: number } };
      } | null>({
        hub: deadHub,
      });
      let attempts = 0;
      const firstFailed = yield* Deferred.make<void>();

      const respawn = forkMakeHubRespawner(startLock, runningRef, 10_000, 1_000);
      const fiber = yield* respawn(deadHub, () =>
        Effect.gen(function* () {
          attempts += 1;
          if (attempts < 3) {
            if (attempts === 1) yield* Deferred.succeed(firstFailed, undefined);
            return yield* Effect.fail("tool missing temporarily");
          }
          return { child: { pid: 200 } };
        }),
      ).pipe(Effect.forkChild);

      yield* Deferred.await(firstFailed);
      // Lock must be released while sleeping between retry attempts.
      yield* startLock.withPermits(1)(Effect.void);

      yield* TestClock.adjust(Duration.millis(1_000));
      yield* TestClock.adjust(Duration.millis(2_000));
      const result = yield* Fiber.join(fiber);
      assert.strictEqual(result?.child.pid, 200);
      assert.strictEqual((yield* Ref.get(runningRef))?.hub.child.pid, 200);
      assert.strictEqual(attempts, 3);
    }),
);
