import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as PeerMcpClient from "../peer/PeerMcpClient.ts";

export const HERE = EnvironmentId.make("env:here");

/** This machine, and what the ones it is linked to do with a call. Without any, none may be made. */
export const testPeers = (call?: PeerMcpClient.PeerMcpClient["Service"]["call"]) =>
  Layer.merge(
    // oxlint-disable-next-line t3code/no-mock-soup-in-tests -- another machine, which answers, sleeps or hangs
    Layer.mock(PeerMcpClient.PeerMcpClient)(call ? { call } : {}),
    // oxlint-disable-next-line t3code/no-mock-soup-in-tests -- only which machine this is
    Layer.mock(ServerEnvironment.ServerEnvironment)({ getEnvironmentId: Effect.succeed(HERE) }),
  );
