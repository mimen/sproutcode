import { assert, describe, expect, it } from "@effect/vitest";
import { withUserDevice } from "@t3tools/shared/forkUserDevice";

import { t3CodeOrchestrationInstructions } from "./orchestrationInstructions.ts";
import { buildRuntimeInstructions } from "./runtimeInstructions.ts";

describe("buildRuntimeInstructions", () => {
  it("ends with the bot block after the folder list, and is unchanged without one", () => {
    const runtimePolicy = {
      cwd: "/work/app",
      workspace: {
        folders: [{ name: "api", path: "/work/api", isGitRepository: true }],
        extraRoots: [],
      },
    };
    const bot = '<bot id="needs-you">\nTriage the queue.\n</bot>';
    const without = buildRuntimeInstructions({ harness: "Codex", runtimePolicy });
    assert.equal(
      buildRuntimeInstructions({ harness: "Codex", runtimePolicy, botInstructions: "" }),
      without,
    );
    assert.equal(
      buildRuntimeInstructions({ harness: "Codex", runtimePolicy, botInstructions: bot }),
      `${without}\n\n${bot}`,
    );
  });

  it("splits charts/pages to html_render and UI screenshots to direct image embeds", () => {
    const instructions = t3CodeOrchestrationInstructions();
    expect(instructions).toContain(
      "For charts, diagrams, comparisons, or pages: pass HTML to `html_preview`, then `html_render`.",
    );
    expect(instructions).toContain(
      "Embed UI screenshots directly as image paths in chat or decision cards; never wrap screenshots in `html_render`.",
    );
    expect(instructions).not.toContain("A screenshot file or text reply doesn't show it.");
  });
});

describe("withUserDevice", () => {
  it("names a same-machine sender with every known detail", () => {
    expect(
      withUserDevice("open the app", {
        label: "T3 Code\nDesktop",
        os: "macOS",
        deviceType: "desktop",
        surface: "desktop",
        sameMachine: true,
      }),
    ).toBe(
      '<user_device>The user sent this message from "T3 Code Desktop" (macOS desktop, desktop) on this machine.</user_device>\n\nopen the app',
    );
  });

  it("names the remote host, or says it is unknown", () => {
    expect(
      withUserDevice("hi", {
        deviceType: "mobile",
        os: "iOS",
        sameMachine: false,
        hostName: "phone.tailnet.ts.net",
      }),
    ).toBe(
      "<user_device>The user sent this message from a device (iOS mobile) on another machine (phone.tailnet.ts.net).</user_device>\n\nhi",
    );
    expect(withUserDevice("hi", { deviceType: "unknown", sameMachine: false })).toBe(
      "<user_device>The user sent this message from an unknown device on another machine (unknown host).</user_device>\n\nhi",
    );
  });

  it("leaves messages without a sender and slash commands unchanged", () => {
    expect(withUserDevice("hi", undefined)).toBe("hi");
    expect(withUserDevice("  /compact", { deviceType: "desktop", sameMachine: true })).toBe(
      "  /compact",
    );
  });
});
