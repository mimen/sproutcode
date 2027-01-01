// fork: agent-messages. The user's reply to an Inbox item, as they wrote it.
import { forkInboxReplyParts } from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { InboxIcon } from "lucide-react";

type Presentation = ReturnType<typeof resolveUserMessagePresentation>;

/** Without the label its agent needs, which the header of the folded bubble says instead. */
export function forkUserMessage(
  presentation: Presentation,
  message: Parameters<typeof forkInboxReplyParts>[0],
) {
  const reply = presentation.attribution === null ? forkInboxReplyParts(message) : null;
  return {
    ...presentation,
    ...(reply && { text: reply.words }),
    inboxReply: reply && { icon: InboxIcon, label: reply.title, fitLabel: false },
  };
}
