import * as Context from "effect/Context";
import * as Layer from "effect/Layer";

import * as ServerSettings from "../src/serverSettings.ts";

/** The settings the harness itself runs on. Under their own name, so a test that brings its own `ServerSettingsService` keeps it. */
export class ForkHarnessSettings extends Context.Service<
  ForkHarnessSettings,
  ServerSettings.ServerSettingsService["Service"]
>()("t3/testkit/forkHarnessSettings") {}

export const layer = Layer.effect(ForkHarnessSettings, ServerSettings.ServerSettingsService);
