// fork: access-card. The one frame for everything an agent needs access for. It only draws.
import type { AccessIcon, AccessRow } from "@t3tools/client-runtime/fork-access-card";
import { accessTimeLeft } from "@t3tools/client-runtime/fork-access-card";
import { secondTick } from "@t3tools/client-runtime/clock";
import { useGT } from "gt-react-native";
import { type ReactNode, use, useState, useSyncExternalStore } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { withUniwind } from "uniwind";

import { SymbolView, type AppSymbolName } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Menu } from "../../components/ui/Menu";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { AccessOnComposer, AccessScroll } from "./ForkAccessScroll";
import { CustomSnoozeSheet } from "./CustomSnoozeSheet";
import { ACCESS_LOGOS } from "./forkAccessLogos";

const Logo = withUniwind(SvgXml);

const SYMBOLS: Partial<Record<AccessIcon, AppSymbolName>> = {
  computer: "laptopcomputer",
  terminal: "apple.terminal",
  card: "creditcard",
  key: "key",
};

export function AccessLogo({ icon, size }: { readonly icon: AccessIcon; readonly size: number }) {
  const logo = ACCESS_LOGOS[icon];
  return logo ? (
    <Logo xml={logo} width={size} height={size} colorClassName="accent-foreground" />
  ) : (
    <SymbolView
      name={SYMBOLS[icon] ?? "globe"}
      size={size * 0.86}
      tintColorClassName="accent-foreground"
      type="monochrome"
    />
  );
}

export const ACCESS_LINE = "border-t border-border";

/** Text so large, or a phone so narrow, that the buttons no longer fit beside each other. */
export function useAccessStacked() {
  const { fontScale, width } = useWindowDimensions();
  return fontScale >= 1.35 || width / fontScale < 330;
}

export function AccessFrame(props: {
  readonly icon: ReactNode;
  readonly name: string;
  readonly line?: string | undefined;
  /** An explanation wraps. An account stays on its line. */
  readonly longLine?: boolean;
  readonly where?: string | undefined;
  readonly link?: { readonly label: string; readonly href: string } | undefined;
  readonly children?: ReactNode;
  readonly error?: string | null | undefined;
  /** Snooze, on the left. */
  readonly start?: ReactNode;
  /** Decline and the one button, on the right. */
  readonly end: ReactNode;
  /** A row of its own, right above the buttons. */
  readonly above?: ReactNode;
  readonly beneath?: ReactNode;
}) {
  const { link } = props;
  const stacked = useAccessStacked();
  const isOnComposer = use(AccessOnComposer);
  const aside = (
    <>
      {link ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={link.label}
          className={cn(
            "-my-[3px] min-h-[44px] flex-row items-center gap-1.5 active:opacity-60",
            !stacked && "max-w-[45%]",
          )}
          onPress={() => void tryOpenExternalUrl(link.href, "secret-request")}
        >
          <AppText
            className="shrink font-t3-medium text-base text-foreground-muted"
            numberOfLines={1}
          >
            {link.label}
          </AppText>
          <SymbolView
            name="arrow.up.right"
            size={13}
            tintColorClassName="accent-foreground-muted"
          />
        </Pressable>
      ) : null}
      {props.where ? (
        <View className={cn("flex-row items-center gap-1.5", !stacked && "max-w-[40%]")}>
          <SymbolView name="server.rack" size={13} tintColorClassName="accent-foreground-muted" />
          <AppText className="shrink text-sm text-foreground-muted" numberOfLines={1}>
            {props.where}
          </AppText>
        </View>
      ) : null}
    </>
  );
  const error = props.error ? (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className={cn(ACCESS_LINE, "flex-row items-start gap-2 px-4 py-3")}
    >
      <SymbolView
        name="exclamationmark.circle"
        size={16}
        tintColorClassName="accent-danger-foreground"
      />
      <AppText className="min-w-0 flex-1 font-t3-medium text-sm leading-5 text-danger-foreground">
        {props.error}
      </AppText>
    </View>
  ) : null;
  const foot = (
    <View
      className={cn(
        ACCESS_LINE,
        stacked
          ? "flex-col-reverse gap-2 p-3"
          : "min-h-[60px] flex-row items-center gap-1 px-2 py-2",
      )}
    >
      {props.start}
      {stacked ? null : <View className="flex-1" />}
      {props.end}
    </View>
  );
  if (isOnComposer)
    return (
      <View className="shrink">
        <AccessScroll>
          {props.line || link || props.where ? (
            <View className={cn("px-4 pb-2.5", !stacked && "flex-row items-center gap-3.5")}>
              <AppText
                className={cn("text-sm leading-5 text-foreground-muted", !stacked && "flex-1")}
                selectable={props.longLine === true}
              >
                {props.line}
              </AppText>
              {aside}
            </View>
          ) : null}
          {props.children}
          {error}
          {props.above}
        </AccessScroll>
        {foot}
        {props.beneath ? <View className="px-4 pb-2">{props.beneath}</View> : null}
      </View>
    );
  return (
    <View className="mb-3">
      <View className="overflow-hidden rounded-[20px] border border-border bg-card">
        <View className="flex-row items-center gap-3.5 px-4 py-3.5">
          <View className="size-8 items-center justify-center">{props.icon}</View>
          <View className="min-w-0 flex-1">
            <AppText
              className="font-t3-medium text-base leading-6 text-foreground"
              numberOfLines={stacked ? 2 : 1}
            >
              {props.name}
            </AppText>
            {props.line ? (
              <AppText
                className="text-sm leading-5 text-foreground-muted"
                selectable={props.longLine === true}
                {...(props.longLine ? {} : { numberOfLines: 1 })}
              >
                {props.line}
              </AppText>
            ) : null}
            {stacked ? aside : null}
          </View>
          {stacked ? null : aside}
        </View>
        {props.children}
        {error}
        {props.above}
        {foot}
      </View>
      {props.beneath}
    </View>
  );
}

// A step of the phone's scale is 14 points, so min-h-11 looks right and is 38 points to a finger.
const TOUCH = "-my-[3px] min-h-[44px] justify-center";

/** The one thing to do. */
export function AccessButton(props: {
  readonly label: string;
  readonly opens?: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const stacked = useAccessStacked();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      className={cn(
        TOUCH,
        "active:opacity-80",
        !stacked && "ml-1 shrink",
        props.disabled && "opacity-60",
      )}
    >
      <View className="min-h-11 flex-row items-center justify-center gap-2 rounded-xl bg-primary px-4 py-1.5">
        <AppText className="shrink text-center font-t3-medium text-base text-primary-foreground">
          {props.label}
        </AppText>
        {props.opens ? (
          <SymbolView
            name="arrow.up.right"
            size={13}
            tintColorClassName="accent-primary-foreground"
          />
        ) : null}
      </View>
    </Pressable>
  );
}

export function AccessQuietButton(props: {
  readonly label: string;
  /** Draws this instead of the words, which are still read out. */
  readonly mark?: ReactNode;
  readonly disabled: boolean;
  readonly onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      {...(props.onPress ? { onPress: props.onPress } : {})}
      className={cn(
        TOUCH,
        "min-w-[44px] items-center px-2.5 active:opacity-60",
        props.disabled && "opacity-50",
      )}
    >
      {props.mark ?? (
        <AppText className="font-t3-medium text-base text-foreground-muted">{props.label}</AppText>
      )}
    </Pressable>
  );
}

/** Another way to answer, with its logo and its words. */
export function AccessRowButton(props: {
  readonly label: string;
  readonly icon: AccessIcon;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      className={cn(
        ACCESS_LINE,
        "min-h-[44px] flex-row items-center gap-3 px-4 py-2.5 active:opacity-60",
        props.disabled && "opacity-50",
      )}
    >
      <AccessLogo icon={props.icon} size={20} />
      <AppText className="shrink font-t3-medium text-base text-foreground">{props.label}</AppText>
    </Pressable>
  );
}

/** Stands where the button was while something else has to finish. */
export function AccessWaiting({ children }: { readonly children: ReactNode }) {
  return (
    <View
      accessibilityLiveRegion="polite"
      className="min-h-11 shrink flex-row items-center gap-2 px-2"
    >
      <SymbolView name="hourglass" size={14} tintColorClassName="accent-foreground-muted" />
      <AppText className="shrink text-sm leading-5 text-foreground-muted">{children}</AppText>
    </View>
  );
}

export function AccessSnooze(props: {
  readonly snoozed: boolean;
  readonly disabled: boolean;
  readonly onSnooze: (until: string | null) => void;
}) {
  const gt = useGT();
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      <AccessQuietButton
        label={props.snoozed ? gt`Wake now` : gt`Snooze`}
        {...(props.snoozed
          ? {}
          : {
              mark: (
                <SymbolView name="clock" size={19} tintColorClassName="accent-foreground-muted" />
              ),
            })}
        disabled={props.disabled}
        onPress={() => (props.snoozed ? props.onSnooze(null) : setChoosing(true))}
      />
      {choosing && !props.disabled ? (
        <CustomSnoozeSheet onClose={() => setChoosing(false)} onSnooze={props.onSnooze} />
      ) : null}
    </>
  );
}

function TimeLeft({ expiresAt }: { readonly expiresAt: number }) {
  const gt = useGT();
  const now = useSyncExternalStore(
    secondTick.subscribe,
    secondTick.getSnapshot,
    secondTick.getSnapshot,
  );
  const time = accessTimeLeft(expiresAt, now);
  return (
    <View className="flex-row items-center gap-1.5">
      <SymbolView name="clock" size={13} tintColorClassName="accent-foreground-muted" />
      <AppText className="text-sm text-foreground-muted" style={{ fontVariant: ["tabular-nums"] }}>
        {gt`${{ time }} left`}
      </AppText>
    </View>
  );
}

/** What a code or a prompt elsewhere is about, with the time it has. */
export function AccessShow(props: {
  readonly heading: string;
  readonly number?: string | undefined;
  readonly expiresAt?: number | undefined;
  readonly children?: ReactNode;
}) {
  const stacked = useAccessStacked();
  return (
    <View className={cn(ACCESS_LINE, "gap-3 px-4 pb-4 pt-3.5")}>
      <View className={stacked ? "gap-1" : "flex-row items-center justify-between gap-3"}>
        <AppText
          className={cn(
            "font-t3-medium text-sm leading-5 text-foreground",
            !stacked && "min-w-0 flex-1",
          )}
        >
          {props.heading}
        </AppText>
        {props.expiresAt === undefined ? null : <TimeLeft expiresAt={props.expiresAt} />}
      </View>
      {props.number ? (
        <AppText
          selectable
          adjustsFontSizeToFit
          numberOfLines={1}
          className="font-t3-medium text-4xl text-foreground"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {props.number}
        </AppText>
      ) : null}
      {props.children}
    </View>
  );
}

/** A label with what belongs to it. */
export function AccessLabelled(props: { readonly label: string; readonly children: ReactNode }) {
  const stacked = useAccessStacked();
  return (
    <View
      className={cn(
        ACCESS_LINE,
        "min-h-12 px-4",
        stacked ? "gap-1 py-3" : "flex-row items-center gap-3 py-2",
      )}
    >
      <AppText className={cn("text-sm leading-5 text-foreground-muted", !stacked && "w-[92px]")}>
        {props.label}
      </AppText>
      <View className={cn("min-w-0", !stacked && "flex-1")}>{props.children}</View>
    </View>
  );
}

export function AccessFact(props: {
  readonly row: AccessRow;
  readonly picked: string | undefined;
  readonly disabled: boolean;
  readonly onPick: (value: string) => void;
}) {
  const { row } = props;
  const options = row.options;
  const picked = options?.find(({ value }) => value === props.picked) ?? options?.[0];
  const stacked = useAccessStacked();
  if (!options || !picked)
    return (
      <AccessLabelled label={row.label}>
        <AppText className="text-sm leading-5 text-foreground">{row.value}</AppText>
      </AccessLabelled>
    );
  const choice = (
    <View className="min-h-[44px] flex-row items-center gap-2">
      <AppText className="shrink font-t3-medium text-base text-foreground">{picked.label}</AppText>
      <SymbolView name="chevron.down" size={12} tintColorClassName="accent-foreground-muted" />
    </View>
  );
  return (
    <AccessLabelled label={row.label}>
      {/* Reaches into the row's own padding, so the row stays as it was. Around the menu, which
          takes touches only within its own frame. */}
      <View className={cn("self-start", !stacked && "-my-2")}>
        {props.disabled ? (
          <View className="opacity-60">{choice}</View>
        ) : (
          <Menu
            accessible
            accessibilityRole="button"
            accessibilityLabel={`${row.label}, ${picked.label}`}
            title={row.label}
            actions={options.map(({ value, label }) => ({
              id: value,
              title: label,
              state: value === picked.value ? "on" : "off",
            }))}
            onPressAction={({ nativeEvent }) => props.onPick(nativeEvent.event)}
          >
            {choice}
          </Menu>
        )}
      </View>
    </AccessLabelled>
  );
}
