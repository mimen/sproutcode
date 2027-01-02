import { useAtomValue } from "@effect/atom-react";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import {
  resolveThreadListSnoozeMenuSelection,
  resolveThreadListSnoozePresets,
} from "@t3tools/client-runtime/state/thread-list";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";

import type { AppBarMenu, AppBarMenuItem } from "../../components/ui/AppBar.types";
import * as Dialog from "../../components/ui/Dialog";
import { serverEnvironment } from "../../state/server";
import { CustomSnoozeSheet } from "../threads/CustomSnoozeSheet";

/** Puts a task off, from the page's bar, as the Inbox does with a request. */
export function useForkTaskSnooze(
  task: Pick<ForkTaskEntry, "environmentId">,
  nowMs: number,
  onSnooze: (until: string) => void,
) {
  const gt = useGT();
  const m = useMessages();
  const [isCustom, setCustom] = useState(false);
  const presets = useAtomValue(
    serverEnvironment.configValueAtom(task.environmentId),
    (config) => config?.settings.snoozePresets,
  );
  const shown = resolveThreadListSnoozePresets(
    { secondary: "snooze", now: new Date(nowMs).toISOString(), presets },
    m,
  ).filter(({ id }) => id !== "indefinite");
  const items: AppBarMenuItem[] = [
    ...shown.map((preset) => ({
      id: preset.id,
      title: preset.label,
      subtitle: preset.whenLabel,
      onPress: () => {
        const selection = resolveThreadListSnoozeMenuSelection({
          event: `snooze:${preset.id}`,
          displayedPresets: shown,
          now: new Date(),
          presets,
          resolve: m,
        });
        if (selection._tag === "selected") onSnooze(selection.preset.snoozedUntil);
        else
          Dialog.alert(
            gt`Could not snooze it`,
            gt`That snooze time has passed. Choose another time.`,
          );
      },
    })),
    {
      id: "custom",
      title: gt({ context: "custom snooze time" })`Custom…`,
      onPress: () => setCustom(true),
    },
  ];
  return {
    menu: {
      title: gt({ context: "verb, snooze the thread" })`Snooze`,
      icon: "clock",
      separateBackground: false,
      items,
    } satisfies AppBarMenu,
    /** Changes when the menu has other times. */
    version: shown.map(({ id, whenLabel }) => id + whenLabel).join(),
    sheet: isCustom ? (
      <CustomSnoozeSheet onClose={() => setCustom(false)} onSnooze={onSnooze} />
    ) : null,
  };
}
