import { forkInboxApproveElsewhere } from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import { Text } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { useTheme } from "../../ui/theme.ts";

/** In place of Merge on T3's own pull request screen, when it was opened from its request. */
export function InboxApproveElsewhere() {
  const theme = useTheme();
  return (
    <Text
      fontSize={14}
      lineHeight={20}
      color={theme.muted}
      numberOfLines={0}
      layout={{ paddingHorizontal: 16, paddingVertical: 12 }}
    >
      {forkInboxApproveElsewhere(useMessages())}
    </Text>
  );
}
