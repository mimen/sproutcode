import type { ComponentType } from "react";

import { type RuleLinksProps, useRuleLinks } from "./useRuleLinks";

/** Fork: draws a reply as it would be, with the rules it names as tags that open. */
export function RuleReply<Props extends RuleLinksProps>({
  of: Reply,
  ...props
}: Props & { readonly of: ComponentType<Props> }) {
  return <Reply {...useRuleLinks(props as unknown as Props)} />;
}
