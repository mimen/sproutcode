import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  forkRuleMentions,
  hasForkRuleLinks,
  markForkRuleLinks,
  parseMarkedForkRule,
} from "@t3tools/shared/forkRuleLinks";
import { useGT } from "gt-react-native";
import { Platform } from "react-native";

import type {
  MarkdownFileContextMenu,
  MarkdownLinkCustomization,
} from "../../native/SelectableMarkdownText.types";
import { openForkRule, useForkRuleLooks } from "../../state/fork-rules";
import { useRuleColors } from "./useRuleColors";

const ICON = require("../../../assets/fork-rule.png");

export interface RuleLinksProps {
  readonly markdown: string;
  readonly environmentId: EnvironmentId;
  readonly citationSource?: { readonly threadId: string; readonly messageId: string };
  readonly linkHandlers: {
    readonly onLinkPress: (href: string, ...rest: never[]) => void;
    readonly fileContextMenu: (
      href: string,
      ...rest: never[]
    ) => MarkdownFileContextMenu | undefined;
    readonly linkCustomization?: (href: string) => MarkdownLinkCustomization | undefined;
  };
}

/** Fork: a reply whose rules the renderer of its text can draw and press. Any other stays as it is. */
export function useRuleLinks<Props extends RuleLinksProps>(props: Props): Props {
  const gt = useGT();
  const { markdown, environmentId, citationSource, linkHandlers } = props;
  const names = hasForkRuleLinks(markdown);
  const look = useForkRuleLooks(names ? environmentId : null);
  const colors = useRuleColors();
  if (!names) return props;
  const nameOf = (ruleId: string) =>
    forkRuleMentions(markdown).find((rule) => rule.ruleId === ruleId)?.name || ruleId;
  const over = gt`Stopped`;
  return {
    ...props,
    markdown: markForkRuleLinks(markdown, look, { stopped: over, small: Platform.OS === "ios" }),
    linkHandlers: {
      ...linkHandlers,
      onLinkPress: (href: string, ...rest: never[]) => {
        const ruleId = parseMarkedForkRule(href)?.ruleId;
        if (!ruleId) return linkHandlers.onLinkPress(href, ...rest);
        openForkRule({
          environmentId,
          ruleId,
          name: nameOf(ruleId),
          messageId: citationSource?.messageId,
          from: citationSource?.threadId ?? "",
        });
      },
      fileContextMenu: (href: string, ...rest: never[]) =>
        parseMarkedForkRule(href)
          ? { title: gt`Rule`, actions: [{ id: "enriched-open-link", title: gt`Show rule` }] }
          : linkHandlers.fileContextMenu(href, ...rest),
      linkCustomization: (href: string) => {
        const rule = parseMarkedForkRule(href);
        if (!rule) return linkHandlers.linkCustomization?.(href);
        const { ink, fill, edge } = colors(rule.stopped);
        const name = nameOf(rule.ruleId);
        return {
          label: rule.stopped ? `${name} · ${over}` : name,
          color: ink,
          icon: ICON,
          iconTintColor: ink,
          forkPill: { fill, edge },
        };
      },
    },
  };
}
