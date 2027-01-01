import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { limitSwitchFor, limitSwitchTurn } from "@t3tools/client-runtime/state/fork-limit-switch";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ServerProvider } from "@t3tools/contracts/server";
import { msg, useGT, useMessages } from "gt-react";
import { useState, type ReactElement } from "react";

import { newMessageId } from "~/lib/utils";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useNowMs } from "../../state/forkTaskPlan";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { InlineButton } from "../ui/button";
import { toastManager } from "../ui/toast";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

/** fork: limit-switch. Continues a thread that hit its usage limit on a model that has room. */
export function ForkLimitSwitch(props: {
  readonly thread: EnvironmentThreadShell;
  readonly providers: ReadonlyArray<ServerProvider>;
}) {
  const { thread } = props;
  const gt = useGT();
  const m = useMessages();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const [pending, setPending] = useState(false);
  const offer = limitSwitchFor(thread.modelSelection, props.providers, useNowMs());
  if (offer === null || thread.settledOverride === "settled") return null;
  const onClick = async () => {
    setPending(true);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: limitSwitchTurn(thread, offer.selection, newMessageId()),
    });
    if (result._tag === "Success") {
      // An earlier pick kept in the draft would send the next message back to the limited model.
      // The new run takes this notice away.
      useComposerDraftStore
        .getState()
        .setModelSelection(scopeThreadRef(thread.environmentId, thread.id), offer.selection);
      return;
    }
    setPending(false);
    toastManager.add({
      type: "error",
      title: m(msg("Could not switch models")),
      description:
        thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("An error occurred.")),
    });
  };
  return (
    <InlineButton touchTarget="padded" disabled={pending} onClick={() => void onClick()}>
      {pending ? gt`Switching...` : gt`Continue on ${{ model: offer.name }}`}
    </InlineButton>
  );
}

/** Puts the offer before the notice's own actions. */
export const withForkLimitSwitch = (
  item: ComposerBannerStackItem,
  offer: ReactElement,
): ComposerBannerStackItem => ({
  ...item,
  actions: (
    <>
      {offer}
      {item.actions}
    </>
  ),
});
