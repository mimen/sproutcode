import type { ForkInboxReach } from "@t3tools/client-runtime/state/fork-inbox-list";
import IconServerOff from "@tabler/icons-react-native/IconServerOff";
import { useGT } from "gt-react-native";
import { withUniwind } from "uniwind";

import { environmentCatalog } from "../../connection/catalog";
import { useAtomCommand } from "../../state/use-atom-command";
import { InboxLine, InboxPill } from "../inbox/InboxRow";

const ServerOff = withUniwind(IconServerOff);

/** The machines whose tasks may be out of date, in one row, as the Inbox says it. */
export function ForkTaskUnreached({
  machines,
}: {
  readonly machines: ForkInboxReach["unreached"];
}) {
  const gt = useGT();
  const retryNow = useAtomCommand(environmentCatalog.retryNow, "environment retry");
  if (machines.length === 0) return null;
  const names = [...new Set(machines.map(({ label }) => label))].join(", ");
  return (
    <InboxLine
      icon={<ServerOff size={18} colorClassName="accent-icon-muted" />}
      title={gt`Could not reach ${{ machines: names }}`}
      trailing={
        <InboxPill
          label={gt`Try again`}
          onPress={() => {
            for (const { environmentId } of machines) void retryNow(environmentId);
          }}
        />
      }
    />
  );
}
