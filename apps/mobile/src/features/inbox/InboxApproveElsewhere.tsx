import { forkInboxApproveElsewhere } from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import { useMessages } from "gt-react-native";

import { AppText } from "../../components/ui/AppText";

/** In place of Merge on T3's own pull request screen, when it was opened from its request. */
export function InboxApproveElsewhere() {
  return (
    <AppText className="border-t border-border-subtle px-4 py-3 text-sm text-foreground-muted">
      {forkInboxApproveElsewhere(useMessages())}
    </AppText>
  );
}
