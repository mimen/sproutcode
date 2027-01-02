import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkFoldedRule } from "@t3tools/shared/forkRuleLinks";

import { RuleChip } from "./RuleChip";

/** Fork: rules beside a line that is no reply: one that work folds under, or an update. */
export function FoldedRules(props: {
  environmentId: EnvironmentId | undefined;
  rules: readonly (Pick<ForkFoldedRule, "ruleId" | "name"> & Partial<ForkFoldedRule>)[] | undefined;
}) {
  const { environmentId, rules } = props;
  if (!environmentId || !rules?.length) return null;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5 ps-0.5">
      {rules.map(({ ruleId, name, count, messageId }) => (
        <RuleChip
          key={ruleId}
          environmentId={environmentId}
          ruleId={ruleId}
          name={name}
          {...(count ? { count } : {})}
          {...(messageId ? { messageId } : {})}
        />
      ))}
    </span>
  );
}
