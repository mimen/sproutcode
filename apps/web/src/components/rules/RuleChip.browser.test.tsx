import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkRuleStopInput } from "@t3tools/contracts/forkRules";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/components/ChatView";
import "~/index.css";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import {
  answerRpc,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  threadWithHistory,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { render } from "../../../test/render";
import ChatMarkdown from "../ChatMarkdown";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- The socket is the only fake layer under the real app.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

it("is a chip only for a rule there is, opens its words, and stops it", async () => {
  let state = "active";
  const stops: ForkRuleStopInput[] = [];
  using _list = answerRpc(WS_METHODS.forkRulesList, () =>
    Effect.sync(() => ({ rules: [{ id: "r1", name: "Small repairs", state }] })),
  );
  using _read = answerRpc(WS_METHODS.forkRuleRead, () =>
    Effect.sync(() => ({
      id: "r1",
      name: "Small repairs",
      words: "Mend what is broken.",
      limits: ["Never prices."],
      state,
      uses: [],
      useCount: 0,
    })),
  );
  using _stop = answerRpc(WS_METHODS.forkRuleStop, (input) => {
    stops.push(input as ForkRuleStopInput);
    state = (input as ForkRuleStopInput).stopped ? "stopped" : "active";
    return Effect.succeed({ id: "r1", name: "Small repairs", state });
  });
  using _environment = installFakeEnvironment([threadWithHistory("scout", 1)], {
    acceptCommands: true,
  });
  await page.viewport(1000, 900);
  await using _app = await openApp(`/${ENVIRONMENT_ID}/scout`);
  await expect.element(page.getByText("Answer 0 for scout.")).toBeVisible();
  const container = document.createElement("div");
  container.className = "fixed inset-x-0 top-0 z-50 bg-background p-8";
  await using _card = await render(
    <RegistryContext value={appAtomRegistry}>
      <ChatMarkdown
        text="Mended the link. [Small repairs](rule:r1) and [Gone](rule:r9), not `[Code](rule:r1)`."
        cwd={undefined}
        environmentId={EnvironmentId.make(ENVIRONMENT_ID)}
      />
    </RegistryContext>,
    { container },
  );
  const chip = page.getByRole("button", { name: "Rule, Small repairs" });
  await expect.element(chip).toBeVisible();
  await expect.poll(() => container.querySelectorAll("button").length).toBe(1);
  expect(container.textContent).toContain("and Gone, not [Code](rule:r1).");
  await chip.click();
  await expect.element(page.getByText("“Mend what is broken.”")).toBeVisible();
  await page.getByRole("button", { name: "Stop rule" }).click();
  await expect.element(page.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Rule, Small repairs, stopped" }))
    .toBeInTheDocument();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.element(page.getByRole("button", { name: "Stop rule" })).toBeVisible();
  expect(stops.map(({ stopped }) => stopped)).toEqual([true, false]);
});
