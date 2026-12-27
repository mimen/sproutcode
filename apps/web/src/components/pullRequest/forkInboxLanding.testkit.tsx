import type { PullRequestDetailView } from "@t3tools/contracts/pullRequest";
import { cloneElement, type ComponentProps, type ReactElement } from "react";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import type { PullRequestDetailPanel } from "./PullRequestDetailPanel";

export function testInboxLanding(
  setup: () => void,
  panel: () => ReactElement<ComponentProps<typeof PullRequestDetailPanel>>,
  shown: { detail: PullRequestDetailView | null },
  detail: PullRequestDetailView,
) {
  it("offers no way to merge beside a request whose agent ships it", async () => {
    setup();
    shown.detail = {
      ...detail,
      headSha: "a".repeat(40),
      mergeability: "mergeable",
      mergeCapabilities: { merge: false, squash: true, rebase: false },
      capabilities: { ...detail.capabilities, actions: ["merge"], mergeMethods: ["squash"] },
      viewerPermissions: { ...detail.viewerPermissions, actions: ["merge"] },
    };
    const merge = { name: "Squash and merge" };
    await using screen = await render(panel());
    await expect.element(screen.getByRole("button", merge), { timeout: 5_000 }).toBeVisible();
    await screen.rerender(cloneElement(panel(), { forkAgentShips: true }));
    await expect.element(screen.getByRole("button", merge)).not.toBeInTheDocument();
  });
}
