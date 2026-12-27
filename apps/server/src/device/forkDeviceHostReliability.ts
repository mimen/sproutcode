import {
  type DeviceError,
  type DeviceHostId,
  DeviceHostUnavailableError,
  type DeviceServiceState,
  LOCAL_DEVICE_HOST_ID,
} from "@t3tools/contracts/device";
import { nodeRuntimeUnavailableMessage } from "@t3tools/shared/nodeRuntime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import type * as Semaphore from "effect/Semaphore";
import * as SynchronizedRef from "effect/SynchronizedRef";

import type * as DeviceHost from "./DeviceHost.ts";

interface DeviceSettingsSnapshot {
  readonly enabled: boolean;
  readonly agentAccessEnabled: boolean;
}

/**
 * Runs host readiness outside `lifecycleLock` so slow/offline hosts do not block others (U5).
 * Re-validates under the lock and stops/clears orphaned hosts disabled or replaced mid-flight.
 */
export function forkMakeDeviceReadiness(
  lifecycleLock: Semaphore.Semaphore,
  hosts: ReadonlyMap<DeviceHostId, DeviceHost.DeviceHost["Service"]>,
  stateRef: SynchronizedRef.SynchronizedRef<{ readonly state: DeviceServiceState }>,
  resolveHost: (
    hostId?: DeviceHostId,
  ) => Effect.Effect<DeviceHost.DeviceHost["Service"], DeviceError>,
) {
  return (
    applySettings: () => Effect.Effect<DeviceSettingsSnapshot, DeviceError>,
    readDeviceSettings: Effect.Effect<DeviceSettingsSnapshot, DeviceError>,
    setHostStatus: (
      hostId: DeviceHostId,
      status: DeviceServiceState["hostStatuses"][string],
    ) => Effect.Effect<DeviceServiceState>,
    publish: (
      update: (state: DeviceServiceState) => DeviceServiceState,
    ) => Effect.Effect<DeviceServiceState>,
    actionableHostFailure: (error: DeviceHost.DeviceHostError) => string | undefined,
  ) => {
    const deps = {
      lifecycleLock,
      hosts,
      stateRef,
      resolveHost,
      applySettings,
      readDeviceSettings,
      setHostStatus,
      publish,
      actionableHostFailure,
    };
    const clearHostStatus = (hostId: DeviceHostId) =>
      deps
        .publish((state) => {
          if (!(hostId in state.hostStatuses) && hostId !== LOCAL_DEVICE_HOST_ID) return state;
          const hostStatuses = { ...state.hostStatuses };
          delete hostStatuses[hostId];
          return {
            ...state,
            ...(hostId === LOCAL_DEVICE_HOST_ID
              ? { hostStatus: "disabled", hostStatusDetail: undefined }
              : {}),
            hostStatuses,
          };
        })
        .pipe(Effect.asVoid);

    const readiness = Effect.fn("DeviceService.readiness")(function* (hostId?: DeviceHostId) {
      const host = yield* deps.lifecycleLock.withPermit(
        Effect.gen(function* () {
          const resolved = yield* deps.resolveHost(hostId);
          if (!(yield* deps.applySettings()).enabled) {
            return yield* new DeviceHostUnavailableError({
              hostId: resolved.id,
              hostLabel: resolved.label,
              reason:
                "Device support is off. Enable it in the Device panel before installing or starting device tools.",
            });
          }
          return resolved;
        }),
      );

      const outcome = yield* host
        .ensureReady((status, detail) =>
          deps.setHostStatus(host.id, { status, detail }).pipe(Effect.asVoid),
        )
        .pipe(Effect.result);

      if (outcome._tag === "Failure") {
        const error = outcome.failure;
        yield* deps.lifecycleLock.withPermit(
          Effect.gen(function* () {
            const currentSettings = yield* deps.readDeviceSettings.pipe(
              Effect.orElseSucceed(() => ({ enabled: false, agentAccessEnabled: false })),
            );
            if (currentSettings.enabled && deps.hosts.get(host.id) === host) {
              yield* deps.setHostStatus(host.id, {
                status: "failed",
                detail:
                  (error._tag === "DeviceHostError" && deps.actionableHostFailure(error)) ||
                  error.message,
              });
            } else {
              yield* clearHostStatus(host.id);
            }
          }),
        );
        return yield* new DeviceHostUnavailableError({
          hostId: host.id,
          hostLabel: host.label,
          reason:
            error._tag === "NodeRuntimeUnavailableError"
              ? nodeRuntimeUnavailableMessage("Local device support")
              : (deps.actionableHostFailure(error) ??
                `Device support failed during ${error.step}.`),
          cause: error,
        });
      }

      const ready = outcome.success;
      const finalized = yield* deps.lifecycleLock.withPermit(
        Effect.gen(function* () {
          const currentSettings = yield* deps.readDeviceSettings;
          if (!currentSettings.enabled) {
            yield* clearHostStatus(host.id);
            return { _tag: "disabled" as const };
          }
          if (deps.hosts.get(host.id) !== host) {
            yield* clearHostStatus(host.id);
            return { _tag: "changed" as const };
          }
          const { state } = yield* SynchronizedRef.get(deps.stateRef);
          if (state.hostStatuses[host.id]?.status !== "ready") {
            yield* deps.setHostStatus(host.id, { status: "ready" });
          }
          return { _tag: "ready" as const, value: { hostId: host.id, ...ready } };
        }),
      );

      if (finalized._tag === "ready") return finalized.value;
      yield* host.stop.pipe(Effect.ignore);
      yield* deps.lifecycleLock.withPermit(clearHostStatus(host.id));
      return yield* new DeviceHostUnavailableError({
        hostId: host.id,
        hostLabel: host.label,
        reason:
          finalized._tag === "disabled"
            ? "Device support is off. Enable it in the Device panel before installing or starting device tools."
            : "Host configuration changed. Retry the operation.",
      });
    });

    const agentReadinessIfSupported = Effect.fn("DeviceService.agentReadinessIfSupported")(
      function* (hostId?: DeviceHostId) {
        const host = yield* deps.lifecycleLock.withPermit(
          Effect.gen(function* () {
            const deviceSettings = yield* deps.applySettings();
            if (!deviceSettings.enabled || !deviceSettings.agentAccessEnabled) return null;
            const resolved = yield* deps.resolveHost(hostId);
            const summary = yield* resolved.summary;
            if (
              summary.kind === "local" &&
              !summary.platforms.some((platform) => platform.available)
            ) {
              return null;
            }
            return resolved;
          }),
        );
        if (host === null) return null;

        const outcome = yield* host
          .ensureAgentReady((phase, detail) =>
            deps.setHostStatus(host.id, { status: phase, detail }).pipe(Effect.asVoid),
          )
          .pipe(Effect.result);

        if (outcome._tag === "Failure") {
          const error = outcome.failure;
          yield* deps.lifecycleLock.withPermit(
            Effect.gen(function* () {
              const currentSettings = yield* deps.readDeviceSettings.pipe(
                Effect.orElseSucceed(() => ({ enabled: false, agentAccessEnabled: false })),
              );
              if (currentSettings.enabled && deps.hosts.get(host.id) === host) {
                yield* deps.setHostStatus(host.id, {
                  status: "failed",
                  detail:
                    (error._tag === "DeviceHostError" && deps.actionableHostFailure(error)) ||
                    error.message,
                });
              } else {
                yield* clearHostStatus(host.id);
              }
            }),
          );
          return yield* new DeviceHostUnavailableError({
            hostId: host.id,
            hostLabel: host.label,
            reason:
              error._tag === "NodeRuntimeUnavailableError"
                ? nodeRuntimeUnavailableMessage("Local device support")
                : error._tag === "DeviceHostTimeoutError"
                  ? `Agent tools did not start within ${error.timeoutMs} ms.`
                  : error._tag === "AgentDeviceStartError"
                    ? error.message
                    : (deps.actionableHostFailure(error) ??
                      `Device support failed during ${error.step}.`),
            cause: error,
          });
        }

        const ready = outcome.success;
        const finalized = yield* deps.lifecycleLock.withPermit(
          Effect.gen(function* () {
            const currentSettings = yield* deps.readDeviceSettings;
            if (!currentSettings.enabled) {
              yield* clearHostStatus(host.id);
              return { _tag: "disabled" as const };
            }
            if (deps.hosts.get(host.id) !== host) {
              yield* clearHostStatus(host.id);
              return { _tag: "changed" as const };
            }
            if (!currentSettings.agentAccessEnabled) {
              return { _tag: "agentDisabled" as const };
            }
            const hostSummaries = yield* Effect.forEach(
              deps.hosts.values(),
              (candidate) => candidate.summary,
            );
            yield* deps.publish((state) => ({ ...state, hosts: hostSummaries }));
            yield* deps.setHostStatus(host.id, { status: "ready" });
            return { _tag: "ready" as const, value: { hostId: host.id, ...ready } };
          }),
        );

        if (finalized._tag === "ready") return finalized.value;
        if (finalized._tag === "agentDisabled") {
          yield* host.stopAgent.pipe(Effect.ignore);
          return null;
        }
        yield* host.stop.pipe(Effect.ignore);
        yield* deps.lifecycleLock.withPermit(clearHostStatus(host.id));
        if (finalized._tag === "disabled") return null;
        return yield* new DeviceHostUnavailableError({
          hostId: host.id,
          hostLabel: host.label,
          reason: "Host configuration changed. Retry the operation.",
        });
      },
    );

    return { readiness, agentReadinessIfSupported };
  };
}

/**
 * Retries respawning a dead local device hub with exponential backoff, releasing `startLock`
 * between tries so callers are not starved (U10).
 */
export function forkMakeHubRespawner<
  Running extends { readonly hub: { readonly child: { readonly pid: unknown } } },
>(
  startLock: Semaphore.Semaphore,
  runningRef: Ref.Ref<Running | null>,
  maxDelayMs: number,
  initialDelayMs = 1_000,
) {
  return Effect.fn("LocalDeviceHost.respawnHubWithBackoff")(function* <E, R>(
    deadHub: Running["hub"],
    spawn: () => Effect.Effect<Running["hub"], E, R>,
  ) {
    const isStillDead = () =>
      Ref.get(runningRef).pipe(Effect.map((c) => c?.hub.child.pid === deadHub.child.pid));
    let retryDelayMs = initialDelayMs;
    while (yield* isStillDead()) {
      const attempt = yield* startLock.withPermits(1)(
        Effect.gen(function* () {
          if (!(yield* isStillDead())) return { _tag: "stopped" as const };
          const spawned = yield* spawn().pipe(Effect.result);
          if (spawned._tag === "Failure") {
            return { _tag: "failed" as const, error: spawned.failure };
          }
          if (!(yield* isStillDead())) return { _tag: "stopped" as const };
          yield* Ref.update(runningRef, (c) =>
            c?.hub.child.pid === deadHub.child.pid
              ? ({ ...c, hub: spawned.success } as Running)
              : c,
          );
          return { _tag: "spawned" as const, hub: spawned.success };
        }),
      );
      if (attempt._tag === "stopped") return null;
      if (attempt._tag === "spawned") return attempt.hub;
      yield* Effect.logWarning("Device hub restart attempt failed; retrying", {
        delayMs: retryDelayMs,
        error: attempt.error,
      });
      yield* Effect.sleep(Duration.millis(retryDelayMs));
      retryDelayMs = Math.min(retryDelayMs * 2, maxDelayMs);
    }
    return null;
  });
}
