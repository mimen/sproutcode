import * as Option from "effect/Option";
import { expect, it } from "vite-plus/test";

import { resolveDesktopSshCliRunner } from "./DesktopSshEnvironment.ts";
import { forkSshCliVersion } from "./forkSshCliVersion.ts";

it("prefers the stamped upstream CLI version over SproutCode's fork-only app version (X1)", () => {
  const runner = resolveDesktopSshCliRunner(
    {
      isDevelopment: false,
      devRemoteT3ServerEntryPath: Option.none(),
      appVersion: "0.1.18-nightly.20261225.10032",
    } as never,
    { T3CODE_FORK_UPSTREAM_CLI_VERSION: "0.1.18-nightly.20261224.6746" },
  );
  expect(runner).toEqual({ archiveVersion: "0.1.18-nightly.20261224.6746" });
});

it("falls back to appVersion when no upstream CLI version is stamped", () => {
  expect(forkSshCliVersion("0.1.18-nightly.20261224.6746", {})).toBe(
    "0.1.18-nightly.20261224.6746",
  );
});
