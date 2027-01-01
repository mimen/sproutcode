import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { useForkBotsByKey, useForkBotsEnvironmentId } from "../../state/forkBots";
import { ForkBotIcon } from "../ForkBotIcon";
import { Button } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

/** fork: tasks. Which bots may put work on the user's Tasks page. */
export function ForkTaskBotsRow() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const { environment } = useSettingsScope();
  const environmentId = useForkBotsEnvironmentId(environment?.environmentId ?? null);
  const byKey = useForkBotsByKey();
  const { forkTaskBots: allowed } = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const bots = [...byKey]
    .flatMap(([key, bot]) => (key.startsWith(`${environmentId}\n`) ? [bot] : []))
    .sort((a, b) => a.name.localeCompare(b.name));
  const names = bots.filter(({ id }) => allowed.includes(id)).map(({ name }) => name);
  return (
    <SettingsRow
      {...setting("fork-task-bots")}
      description={gt`Bots that can hand you the part of their work only a person can do. It shows up under Tasks.`}
      serverScoped
      settingKeys={["forkTaskBots"]}
      resetAction={
        allowed.length > 0 ? (
          <SettingResetButton
            ariaLabel={gt`Let no bot hand you tasks`}
            onClick={() => updateSettings({ forkTaskBots: [] })}
          />
        ) : null
      }
      control={
        bots.length === 0 ? null : (
          <Menu>
            <MenuTrigger render={<Button size="compact" variant="outline" />}>
              <span className="max-w-64 truncate">
                {names.length > 0 ? names.join(", ") : gt({ context: "no bots chosen" })`None`}
              </span>
              <ChevronDownIcon className="size-3.5" />
            </MenuTrigger>
            <MenuPopup align="end">
              {bots.map((bot) => (
                <MenuCheckboxItem
                  key={bot.id}
                  checked={allowed.includes(bot.id)}
                  onCheckedChange={(checked) =>
                    updateSettings({
                      forkTaskBots: checked
                        ? [...allowed, bot.id]
                        : allowed.filter((id) => id !== bot.id),
                    })
                  }
                >
                  <span className="flex items-center gap-2">
                    <ForkBotIcon bot={bot} />
                    {bot.name}
                  </span>
                </MenuCheckboxItem>
              ))}
            </MenuPopup>
          </Menu>
        )
      }
    />
  );
}
