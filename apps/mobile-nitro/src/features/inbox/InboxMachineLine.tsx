import type { ForkInboxUnreached } from "@t3tools/client-runtime/state/fork-inbox-phone";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg } from "gt-i18n";

import { useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import { environmentCatalog } from "../../state/environments.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { Icon } from "../../ui/Icon.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useInboxTime } from "./InboxFacts.tsx";
import { InboxLine, InboxPill } from "./InboxRow.tsx";

/** The machines whose part of a list is missing, and a way to try them again. */
export function InboxMachineLine(props: {
  readonly machine: ForkInboxUnreached;
  readonly nowMs: number;
  readonly onRetried?: (environmentId: EnvironmentId) => void;
}) {
  const { machine, nowMs } = props;
  const m = useMessages();
  const theme = useTheme();
  const locale = useFormattingLocale();
  const formatTime = useInboxTime();
  const at = machine.reachedAt;
  const iso = at === undefined ? "" : new Date(at).toISOString();
  const time =
    at === undefined
      ? ""
      : new Date(at).toDateString() === new Date(nowMs).toDateString()
        ? formatTime(iso)
        : forkInboxStamp(iso, { nowMs, locale, formatTime, m });
  return (
    <InboxLine
      icon={<Icon name="server-off" size={18} color={theme.iconMuted} />}
      title={m(msg`Could not reach ${{ machines: machine.names }}`)}
      subtitle={time ? m(msg`Last reached ${{ time }}`) : ""}
      trailing={
        <InboxPill
          label={m(msg("Try again"))}
          onPress={() => {
            for (const environmentId of machine.environmentIds)
              void runAtomCommand(appAtomRegistry, environmentCatalog.retryNow, environmentId).then(
                () => props.onRetried?.(environmentId),
              );
          }}
        />
      }
    />
  );
}
