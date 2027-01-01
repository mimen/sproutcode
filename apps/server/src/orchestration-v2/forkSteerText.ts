import {
  type OrchestrationV2ConversationMessage,
  withMessageSenderNote,
} from "@t3tools/contracts/orchestrationV2";
import { withForkTypedReplyRules } from "@t3tools/provider-core/server/forkInboxInstructions";
import { projectComposerContextForProvider } from "@t3tools/shared/composerContextReferences";
import { withUserDevice } from "@t3tools/shared/forkUserDevice";

/** What a provider is sent for a message that joins a running turn. */
export const forkSteerText = (message: OrchestrationV2ConversationMessage) =>
  withForkTypedReplyRules(
    message,
    withUserDevice(
      withMessageSenderNote(
        message,
        projectComposerContextForProvider({
          text: message.text,
          records: message.context?.records ?? [],
        }),
      ),
      message.sender,
    ),
  );
