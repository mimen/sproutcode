import { forkTaskDayLabel, isForkTaskDayOver } from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import type { ForkTaskKind } from "@t3tools/contracts/forkTasks";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import type { ReactNode } from "react";

import { useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { useTheme } from "../../ui/theme.ts";

export const TASK_KIND_ICONS: Record<ForkTaskKind, string> = {
  call: "phone",
  computer: "laptopcomputer",
  errand: "car",
  hands: "hammer",
};

/** Who the user deals with, or else where they have to be. */
export function taskSubject({ kind, contact, person, place }: ForkTaskEntry) {
  const who = contact?.name ?? person;
  const goes = kind === "errand" || kind === "hands";
  if (place && (goes || !who)) return { icon: "building.2", name: place.name };
  return who ? { icon: "person", name: who } : null;
}

export function useTaskDeadline(nowMs: number) {
  const m = useMessages();
  const locale = useFormattingLocale();
  return (day: string) => {
    const over = isForkTaskDayOver(day, nowMs);
    const date = forkTaskDayLabel(day, nowMs, locale);
    return { over, label: over ? m(msg`Was due ${{ date }}`) : date };
  };
}

/** A small fact with its icon before it. */
export function TaskFact(props: { readonly icon: ReactNode; readonly children: string }) {
  const theme = useTheme();
  return (
    <View layout={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
      <View layout={{ width: 16, height: 20, alignItems: "center", justifyContent: "center" }}>
        {props.icon}
      </View>
      <Text fontSize={14} lineHeight={20} color={theme.muted} layout={{ flexShrink: 1 }}>
        {props.children}
      </Text>
    </View>
  );
}

export function TaskDeadline(props: { readonly day: string; readonly nowMs: number }) {
  const theme = useTheme();
  const { over, label } = useTaskDeadline(props.nowMs)(props.day);
  const color = over ? theme.danger : theme.foreground;
  return (
    <View layout={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Icon name="hourglass" size={13} color={color} />
      <Text fontSize={14} lineHeight={20} color={color}>
        {label}
      </Text>
    </View>
  );
}
