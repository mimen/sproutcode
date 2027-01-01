import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import { limitSwitchFor, limitSwitchTurn } from "@t3tools/client-runtime/state/fork-limit-switch";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { MessageId } from "@t3tools/contracts/baseSchemas";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT, useMessages } from "gt-react-native";
import { useState, type ComponentType } from "react";
import { View } from "react-native";

import { useNowMinuteMs } from "../../lib/clock";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { uuidv4 } from "../../lib/uuid";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { updateComposerDraftSettings } from "../../state/use-composer-drafts";

/** fork: limit-switch. Continues a thread that hit its usage limit on a model that has room. */
export function ForkLimitSwitch(props: {
  readonly thread: EnvironmentThreadShell;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly onError: (message: string | null) => void;
  readonly Action: ComponentType<{ label: string; disabled: boolean; onPress: () => void }>;
}) {
  const { thread, Action } = props;
  const gt = useGT();
  const m = useMessages();
  const startTurn = useAtomCommand(threadEnvironment.startTurn, {
    label: "switch limited thread",
    reportFailure: false,
  });
  const [pending, setPending] = useState(false);
  const offer = limitSwitchFor(thread.modelSelection, props.providers, useNowMinuteMs());
  if (offer === null || thread.settledOverride === "settled") return null;
  const onPress = async () => {
    setPending(true);
    props.onError(null);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: {
        ...limitSwitchTurn(thread, offer.selection, MessageId.make(uuidv4())),
        creationSource: "mobile",
      },
    });
    if (AsyncResult.isFailure(result)) {
      setPending(false);
      props.onError(
        errorDisplayMessage(squashAtomCommandFailure(result), m) ?? gt`Could not switch models.`,
      );
      return;
    }
    // An earlier pick kept in the draft would send the next message back to the limited model.
    updateComposerDraftSettings(scopedThreadKey(thread.environmentId, thread.id), {
      modelSelection: undefined,
    });
  };
  return (
    // Its own row: the card hides its other actions when the provider gave no reset time.
    <View className="-mb-3 -mt-2 flex-row">
      <Action
        label={pending ? gt`Switching...` : gt`Continue on ${{ model: offer.name }}`}
        disabled={pending}
        onPress={() => void onPress()}
      />
    </View>
  );
}
