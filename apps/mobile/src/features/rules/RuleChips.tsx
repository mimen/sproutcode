import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkFoldedRule } from "@t3tools/shared/forkRuleLinks";
import { useGT } from "gt-react-native";
import { Image, Pressable, useWindowDimensions, View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { openForkRule, useForkRuleLooks } from "../../state/fork-rules";
import { useRuleColors } from "./useRuleColors";

const ICON = require("../../../assets/fork-rule.png");
const ICON_SIZE = 10;

/** Fork: how a rule looks where it is not part of a reply's text: a small tag. */
export function RuleBadge(props: {
  readonly name: string;
  readonly stopped: boolean;
  readonly count?: number | undefined;
}) {
  const gt = useGT();
  const { fontScale } = useWindowDimensions();
  const { ink, fill, edge } = useRuleColors()(props.stopped);
  const size = ICON_SIZE * fontScale;
  return (
    <View
      className="max-w-full shrink flex-row items-center gap-1 rounded-full border pr-1.5 pl-1"
      style={{ borderColor: edge, backgroundColor: fill }}
    >
      <Image source={ICON} style={{ width: size, height: size, tintColor: ink }} />
      <AppText
        numberOfLines={1}
        className="shrink font-t3-medium text-3xs"
        style={{ color: ink, textDecorationLine: props.stopped ? "line-through" : "none" }}
      >
        {props.name}
      </AppText>
      {(props.count ?? 1) > 1 && (
        <AppText className="text-3xs tabular-nums" style={{ color: ink }}>
          ×{props.count}
        </AppText>
      )}
      {props.stopped && (
        <AppText className="text-3xs" style={{ color: ink }}>{gt`Stopped`}</AppText>
      )}
    </View>
  );
}

/** The rules beside a line that is no reply: one that work folds under, or an update. */
export function RuleChips(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: string;
  readonly rules:
    | ReadonlyArray<Pick<ForkFoldedRule, "ruleId" | "name"> & Partial<ForkFoldedRule>>
    | undefined;
}) {
  const gt = useGT();
  const { environmentId, threadId, rules } = props;
  const look = useForkRuleLooks(rules?.length ? environmentId : null);
  if (!rules?.length) return null;
  return (
    <View className="max-w-[55%] shrink flex-row flex-wrap justify-end gap-1.5">
      {rules.map(({ ruleId, name, count, messageId }) => {
        const now = look(ruleId);
        return now === "plain" ? null : (
          <Pressable
            key={ruleId}
            accessibilityRole="button"
            accessibilityLabel={
              now === "stopped" ? gt`Rule, ${{ name }}, stopped` : gt`Rule, ${{ name }}`
            }
            // The tag stays small, and 44 points around it can be pressed.
            hitSlop={{ top: 14, bottom: 14, left: 6, right: 6 }}
            onPress={() =>
              openForkRule({ environmentId, ruleId, name, messageId, from: String(threadId) })
            }
            className="shrink active:opacity-60"
          >
            <RuleBadge name={name} stopped={now === "stopped"} count={count} />
          </Pressable>
        );
      })}
    </View>
  );
}
