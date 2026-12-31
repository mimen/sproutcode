import { useAtom } from "@effect/atom-react";
import { RunId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";

import { useForkQueueExpanded } from "./forkQueuedRunsThreadState";
import { queueBusyRunAtom } from "./useSendQueuedRun";

// Busy state is upstream's per-thread atom; the expanded state is the fork's.
function Harness(props: { readonly threadKey: string }) {
  const [showAll, setShowAll] = useForkQueueExpanded(props.threadKey);
  const [busyRunId, setBusyRunId] = useAtom(queueBusyRunAtom(props.threadKey));
  return (
    <div>
      <span data-testid="busy">{busyRunId ?? "none"}</span>
      <span data-testid="expanded">{String(showAll)}</span>
      <button type="button" onClick={() => setBusyRunId(RunId.make("run-a"))}>
        lock
      </button>
      <button type="button" onClick={() => setShowAll(true)}>
        expand
      </button>
    </div>
  );
}

it("scopes busyRunId and showAll per threadKey across unkeyed thread switches", async () => {
  await using screen = await render(<Harness threadKey="env-1:thread-a" />);
  await page.getByRole("button", { name: "lock" }).click();
  await page.getByRole("button", { name: "expand" }).click();
  await expect.element(page.getByTestId("busy")).toHaveTextContent("run-a");
  await expect.element(page.getByTestId("expanded")).toHaveTextContent("true");

  // Switch unkeyed to Thread B: neither busyRunId nor showAll may leak.
  await screen.rerender(<Harness threadKey="env-1:thread-b" />);
  await expect.element(page.getByTestId("busy")).toHaveTextContent("none");
  await expect.element(page.getByTestId("expanded")).toHaveTextContent("false");

  // Round-trip back to Thread A: its in-flight run is still locked.
  await screen.rerender(<Harness threadKey="env-1:thread-a" />);
  await expect.element(page.getByTestId("busy")).toHaveTextContent("run-a");
});
