// fork: agent-messages
import { forkShownProject } from "@t3tools/client-runtime/thread-row-layout";
import type { ForkAgentPeer } from "@t3tools/client-runtime/work-log/fork-agent-messages";
import { View } from "react-native";

import { ProjectFavicon } from "../../components/ProjectFavicon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { useProject, useQuietThreadShell } from "../../state/entities";
import { ForkThreadBotMark } from "./forkBotIcon";

const SIZE = 16;

/** A bot by its own icon, another thread by its project's, and one that can't be read as a message. */
export function ForkAgentIcon({ thread }: { readonly thread: ForkAgentPeer["ref"] }) {
  const shell = useQuietThreadShell(thread);
  const project = forkShownProject(
    useProject(shell && { environmentId: shell.environmentId, projectId: shell.projectId }),
  );
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="items-center justify-center"
      style={{ width: SIZE, height: SIZE }}
    >
      {shell?.botId ? (
        <ForkThreadBotMark environmentId={shell.environmentId} botId={shell.botId} />
      ) : project ? (
        <ProjectFavicon
          environmentId={project.environmentId}
          faviconPath={project.faviconPath}
          projectIcon={project.projectIcon}
          projectTitle={project.title}
          size={SIZE}
          workspaceRoot={project.workspaceRoot}
        />
      ) : (
        <SymbolView
          name="bubble.left.and.bubble.right"
          size={14}
          tintColorClassName="accent-foreground-muted"
          type="monochrome"
        />
      )}
    </View>
  );
}
