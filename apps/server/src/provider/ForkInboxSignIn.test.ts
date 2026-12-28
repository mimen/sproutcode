import { assert, describe, it } from "@effect/vitest";
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import {
  ThreadId,
  AuthSessionId,
  CommandId,
  RuntimeRequestId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { type ProviderAuthState, ProviderAuthStartInput } from "@t3tools/contracts/providerSetup";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import { canResumeInboxSignIn, waitForInboxSignIn } from "./ForkInboxSignIn.ts";

const decodeInboxStart = Schema.decodeUnknownEffect(ProviderAuthStartInput);
const instanceId = ProviderInstanceId.make("antigravity-personal");
const otherInstanceId = ProviderInstanceId.make("antigravity-work");
const flowId = "test-sign-in-flow";

const idleAuthState: ProviderAuthState = {
  instanceId,
  phase: "idle",
  flowId: null,
  authorizationUrl: null,
  expiresAt: null,
  message: null,
};

const waitingAuthState: ProviderAuthState = {
  ...idleAuthState,
  phase: "waiting",
  flowId,
  authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=test-state",
  expiresAt: "2026-09-02T00:05:00.000Z",
};

describe("ProviderAuthService", () => {
  it.effect("an expired sign-in cannot resume a request after retry", () =>
    Effect.gen(function* () {
      const target = {
        threadId: ThreadId.make("inbox"),
        requestId: RuntimeRequestId.make("fork:inbox:retry:0"),
        questionId: "decision-1",
      };
      const nowMs = yield* Clock.currentTimeMillis;
      const original = {
        ...waitingAuthState,
        expiresAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs + 1000)),
      };
      const callback = yield* Deferred.make<ProviderAuthState>();
      const first = yield* waitForInboxSignIn(
        target,
        original,
        Stream.fromEffect(Deferred.await(callback)),
      ).pipe(Effect.forkScoped);
      yield* TestClock.adjust("1 second");
      const retry = {
        ...original,
        flowId: "retry",
        expiresAt: DateTime.formatIso(DateTime.makeUnsafe(nowMs + 2000)),
      };
      const late = { ...original, phase: "succeeded" as const };
      yield* Deferred.succeed(callback, late);
      assert.isUndefined(yield* Fiber.join(first));
      assert.isUndefined(yield* waitForInboxSignIn(target, original, Stream.make(late)));
      const response = yield* waitForInboxSignIn(
        target,
        retry,
        Stream.make({ ...retry, phase: "succeeded" }),
      );
      assert.deepStrictEqual(response?.answers, {
        "decision-1": "Signed in to antigravity-personal.",
      });
    }),
  );

  it.effect(
    "only the matching owner flow can answer and no authorization data reaches the thread",
    () =>
      Effect.gen(function* () {
        const { forkInbox: target } = yield* decodeInboxStart({
          instanceId,
          forkInbox: {
            threadId: "inbox",
            requestId: "fork:inbox:test:0",
            questionId: "decision-3",
          },
        });
        assert.isDefined(target);
        const started = { ...waitingAuthState, expiresAt: null };
        const owner = AuthSessionId.make("owner");
        const allowed = {
          sessionId: owner,
          scopes: [AuthProvidersManageScope, AuthOrchestrationOperateScope] as const,
          expiresAt: DateTime.makeUnsafe(100),
        };
        assert.isTrue(canResumeInboxSignIn([allowed], owner, 99));
        assert.isFalse(canResumeInboxSignIn([allowed], owner, 100));
        assert.isFalse(canResumeInboxSignIn([], owner, 99));
        assert.isFalse(canResumeInboxSignIn([allowed], AuthSessionId.make("other"), 99));
        for (const scope of allowed.scopes)
          assert.isFalse(canResumeInboxSignIn([{ ...allowed, scopes: [scope] }], owner, 99));
        const success = { ...started, phase: "succeeded" as const, message: "private callback" };
        for (const interrupted of [
          { ...success, flowId: "replacement" },
          { ...success, instanceId: otherInstanceId },
          { ...started, phase: "failed" as const },
          { ...started, phase: "cancelled" as const },
        ]) {
          assert.isUndefined(
            yield* waitForInboxSignIn(target, started, Stream.make(interrupted, success)),
          );
        }
        const response = yield* waitForInboxSignIn(
          target,
          started,
          Stream.make(started, success, success),
        );
        assert.deepStrictEqual(response, {
          type: "runtime-request.respond",
          createdBy: "system",
          creationSource: "server",
          commandId: CommandId.make("inbox-sign-in:fork:inbox:test:0:decision-3:test-sign-in-flow"), // fork: inbox
          threadId: target.threadId,
          requestId: target.requestId,
          answers: { "decision-3": "Signed in to antigravity-personal." },
        });
      }),
  );
});
