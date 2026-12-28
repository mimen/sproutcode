import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { Switch } from "../ui/switch";
import { useSearchableSetting } from "./settingsSearch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";

/** Whether picking an answer to an agent's question also sends it. */
export function ForkSendOnPickRow() {
  const gt = useGT();
  const isOn = useClientSettings((settings) => settings.forkSendOnPick);
  const set = (forkSendOnPick: boolean) => updateClientSettings({ forkSendOnPick });
  const setting = useSearchableSetting()("fork-send-on-pick");
  return (
    <SettingsRow
      {...setting}
      description={gt`Picking the answer to an agent's question sends it and opens the next request. You can undo it for a few seconds. Choices that pay, send, publish, delete, cancel, sign, book or give access wait for Send. So do pull requests, questions with several answers and anything with words or files.`}
      resetAction={
        isOn === DEFAULT_CLIENT_SETTINGS.forkSendOnPick ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset sending a choice to default`}
            onClick={() => set(DEFAULT_CLIENT_SETTINGS.forkSendOnPick)}
          />
        )
      }
      control={
        <Switch
          checked={isOn}
          aria-label={setting.title}
          onCheckedChange={(on) => set(Boolean(on))}
        />
      }
    />
  );
}
