import { describe, expect, it, vi } from "vite-plus/test";

import { SessionControl } from "./SessionControl.ts";
import { forkLeaveBusyPage } from "./forkPreviewReliability.ts";

describe("preview reliability (U1, U4)", () => {
  it("SessionControl.system returns a rejected promise instead of throwing synchronously after close (U1)", async () => {
    const control = new SessionControl("agent");
    control.close();
    const promise = control.system(async () => "ok");
    await expect(promise).rejects.toThrow(/closed/i);
  });

  it("forkLeaveBusyPage dismisses blocking JS dialogs and preserves beforeunload dialogs (U4)", async () => {
    const dismissAlert = vi.fn(async () => undefined);
    const broadcast = vi.fn();
    const send = vi.fn(async () => ({ result: { value: true } }));
    const alertTab = { dialog: { type: "alert", dismiss: dismissAlert } };

    await forkLeaveBusyPage(alertTab, { send } as never, broadcast, 200);
    expect(dismissAlert).toHaveBeenCalledTimes(1);
    expect(alertTab.dialog).toBeNull();
    expect(broadcast).toHaveBeenCalledTimes(1);

    const dismissBeforeUnload = vi.fn(async () => undefined);
    const unloadTab = { dialog: { type: "beforeunload", dismiss: dismissBeforeUnload } };
    await forkLeaveBusyPage(unloadTab, { send } as never, broadcast, 200);
    expect(dismissBeforeUnload).not.toHaveBeenCalled();
    expect(unloadTab.dialog).not.toBeNull();
  });
});
