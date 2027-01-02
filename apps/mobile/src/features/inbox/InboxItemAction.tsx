import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";
import { useGT } from "gt-react-native";
import { Pressable, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { Menu } from "../../components/ui/Menu";
import { cn } from "../../lib/cn";

/** Why the action is off, under its button. */
export function InboxItemActionHint({ lead }: { readonly lead: ForkItemLead }) {
  const gt = useGT();
  return lead === "off" ? (
    <AppText
      textRole="caption"
      accessibilityLiveRegion="polite"
      className="text-center text-foreground-muted"
    >
      {gt`Send or clear your message first`}
    </AppText>
  ) : null;
}

/** The button that ships a pull request, wherever its card is. */
export function InboxShipAction(props: {
  readonly ships: ThreadPendingUserInput["questions"][number]["options"];
  readonly lead: ForkItemLead;
  readonly disabled: boolean;
  readonly onShip: (label: string) => void;
}) {
  const [toShip, ...others] = props.ships;
  return toShip ? (
    <InboxItemAction
      lead={props.lead}
      icon="arrow.up"
      label={recommendedOption(toShip).label}
      disabled={props.disabled}
      onPress={() => props.onShip(toShip.label)}
      more={others.map(({ label, description }) => ({
        label,
        description,
        onPress: () => props.onShip(label),
      }))}
    />
  ) : null;
}

/** The button that does what an item is for. Other ways to do the same open from the arrow beside it. */
export function InboxItemAction(props: {
  readonly lead: ForkItemLead;
  readonly label: string;
  readonly icon: AppSymbolName;
  readonly disabled: boolean;
  readonly onPress: () => void;
  /** Beside it, and never filled. */
  readonly second?: { readonly label: string; readonly onPress: () => void };
  readonly more?: readonly {
    readonly label: string;
    readonly description?: string | undefined;
    readonly onPress: () => void;
  }[];
}) {
  const { lead, second, more = [] } = props;
  const gt = useGT();
  const disabled = props.disabled || lead === "off";
  const isQuiet = lead === "quiet";
  return (
    <View className="gap-1.5">
      <View className="flex-row gap-2">
        {second ? (
          <View className="min-w-0 flex-1">
            <Button
              fullWidth
              tone="secondary"
              label={second.label}
              disabled={disabled}
              onPress={second.onPress}
            />
          </View>
        ) : null}
        <View className="min-w-0 flex-1">
          <Button
            fullWidth
            tone={isQuiet ? "secondary" : "primary"}
            icon={props.icon}
            label={props.label}
            disabled={disabled}
            onPress={props.onPress}
          />
        </View>
        {more.length > 0 ? (
          <Menu
            actions={more.map(({ label, description }) => ({
              id: label,
              title: label,
              ...(description && description !== label ? { subtitle: description } : {}),
            }))}
            onPressAction={({ nativeEvent }) =>
              more.find(({ label }) => label === nativeEvent.event)?.onPress()
            }
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Other ways`}
              accessibilityState={{ disabled }}
              disabled={disabled}
              className={cn(
                "h-[44px] w-[44px] items-center justify-center rounded-full active:opacity-70 android:h-[48px] android:w-[48px]",
                disabled ? "bg-subtle-strong opacity-50" : isQuiet ? "bg-secondary" : "bg-primary",
              )}
            >
              <SymbolView
                name="chevron.down"
                size={15}
                weight="semibold"
                tintColorClassName={
                  disabled
                    ? "accent-foreground-muted"
                    : isQuiet
                      ? "accent-secondary-foreground"
                      : "accent-primary-foreground"
                }
              />
            </Pressable>
          </Menu>
        ) : null}
      </View>
      <InboxItemActionHint lead={lead} />
    </View>
  );
}
