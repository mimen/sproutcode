// fork: access-card. apps/mobile's ForkAccessFrame: the one frame for everything an agent needs
// access for. It only draws.
import type { AccessIcon, AccessRow } from "@t3tools/client-runtime/fork-access-card";
import { accessTimeLeft } from "@t3tools/client-runtime/fork-access-card";
import { secondTick } from "@t3tools/client-runtime/clock";
import { msg } from "gt-i18n";
import { type ReactNode, useSyncExternalStore } from "react";
import { Image, Text, View } from "nitro-ui-renderer";
import type { ImageLoader } from "nitro-ui-renderer/hybrids";

import { useMessages } from "../../i18n/messages.ts";
import { openUrl } from "../../platform/native.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";
import { chooseCustomSnooze } from "../home/threadListActions.ts";
import accessibility from "./accessIcons/accessibility.svg";
import anthropic from "./accessIcons/anthropic.svg";
import apple from "./accessIcons/apple.svg";
import github from "./accessIcons/github.svg";
import gmail from "./accessIcons/gmail.svg";
import google from "./accessIcons/google.svg";
import linear from "./accessIcons/linear.svg";
import onePassword from "./accessIcons/1password.svg";
import openai from "./accessIcons/openai.svg";
import screenRecording from "./accessIcons/screen-recording.svg";
import slack from "./accessIcons/slack.svg";

const LOGOS: Partial<Record<AccessIcon, ImageLoader>> = {
  accessibility,
  gmail,
  google,
  "screen-recording": screenRecording,
  slack,
};
/** Marks in one color, which follow the text. */
const MARKS: Partial<Record<AccessIcon, ImageLoader>> = {
  "1password": onePassword,
  anthropic,
  apple,
  github,
  linear,
  openai,
};
const SYMBOLS: Partial<Record<AccessIcon, string>> = {
  computer: "laptopcomputer",
  terminal: "apple.terminal",
  card: "creditcard",
  key: "key",
};

export function AccessLogo(props: { readonly icon: AccessIcon; readonly size: number }) {
  const theme = useTheme();
  const { icon, size } = props;
  const logo = LOGOS[icon] ?? MARKS[icon];
  if (!logo)
    return <Icon name={SYMBOLS[icon] ?? "globe"} size={size * 0.86} color={theme.foreground} />;
  return (
    <Image
      image={logo}
      resizeMode="contain"
      layout={{ width: size, height: size }}
      {...(MARKS[icon] ? { style: { tintColor: theme.foreground } } : {})}
    />
  );
}

function Line() {
  const theme = useTheme();
  return <View layout={{ height: 1 }} style={{ background: theme.border }} />;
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
  const theme = useTheme();
  const { link } = props;
  return (
    <View>
      <View
        layout={{ borderWidth: 1, overflow: "hidden" }}
        style={{ background: theme.card, cornerRadius: 20, borderColor: theme.border }}
      >
        <View
          layout={{
            flexDirection: "row",
            alignItems: "center",
            gap: 14,
            paddingHorizontal: 16,
            paddingVertical: 14,
          }}
        >
          <View layout={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}>
            {props.icon}
          </View>
          <View layout={{ flex: 1 }}>
            <Text
              fontSize={16}
              lineHeight={24}
              fontWeight="medium"
              color={theme.foreground}
              numberOfLines={1}
            >
              {props.name}
            </Text>
            {props.line ? (
              <Text
                fontSize={14}
                lineHeight={20}
                color={theme.muted}
                numberOfLines={props.longLine ? 0 : 1}
              >
                {props.line}
              </Text>
            ) : null}
          </View>
          {link ? (
            <View layout={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 }}>
              <Text fontSize={16} fontWeight="medium" color={theme.muted} numberOfLines={1}>
                {link.label}
              </Text>
              <Icon name="arrow.up.right" size={13} color={theme.muted} />
              <MenuOverlay
                items={[]}
                onSelect={() => {}}
                accessibilityTitle={link.label}
                onPress={() => openUrl(link.href)}
              />
            </View>
          ) : null}
          {props.where ? (
            <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="server.rack" size={13} color={theme.muted} />
              <Text fontSize={14} color={theme.muted} numberOfLines={1}>
                {props.where}
              </Text>
            </View>
          ) : null}
        </View>
        {props.children}
        {props.error ? (
          <>
            <Line />
            <View
              layout={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 8,
                paddingHorizontal: 16,
                paddingVertical: 12,
              }}
            >
              <Icon name="exclamationmark.circle" size={16} color={theme.danger} />
              <Text
                fontSize={14}
                lineHeight={20}
                fontWeight="medium"
                color={theme.danger}
                numberOfLines={0}
                layout={{ flex: 1 }}
              >
                {props.error}
              </Text>
            </View>
          </>
        ) : null}
        {props.above}
        <Line />
        <View
          layout={{
            minHeight: 60,
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            padding: 8,
          }}
        >
          {props.start}
          <View layout={{ flex: 1 }} />
          {props.end}
        </View>
      </View>
      {props.beneath}
    </View>
  );
}

/** The one thing to do. */
export function AccessButton(props: {
  readonly label: string;
  readonly opens?: boolean;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      layout={{
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        marginLeft: 4,
        flexShrink: 1,
        paddingHorizontal: 16,
        paddingVertical: 6,
      }}
      style={{ background: theme.primary, cornerRadius: 12, opacity: props.disabled ? 0.6 : 1 }}
    >
      <Text
        fontSize={16}
        fontWeight="medium"
        color={theme.primaryForeground}
        numberOfLines={0}
        layout={{ flexShrink: 1 }}
      >
        {props.label}
      </Text>
      {props.opens ? (
        <Icon name="arrow.up.right" size={13} color={theme.primaryForeground} />
      ) : null}
      {props.disabled ? null : (
        <MenuOverlay
          items={[]}
          onSelect={() => {}}
          accessibilityTitle={props.label}
          onPress={props.onPress}
        />
      )}
    </View>
  );
}

export function AccessQuietButton(props: {
  readonly label: string;
  /** Draws this instead of the words, which are still read out. */
  readonly mark?: ReactNode;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      layout={{
        minHeight: 44,
        minWidth: 44,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 10,
      }}
      style={{ opacity: props.disabled ? 0.5 : 1 }}
    >
      {props.mark ?? (
        <Text fontSize={16} fontWeight="medium" color={theme.muted}>
          {props.label}
        </Text>
      )}
      {props.disabled ? null : (
        <MenuOverlay
          items={[]}
          onSelect={() => {}}
          accessibilityTitle={props.label}
          onPress={props.onPress}
        />
      )}
    </View>
  );
}

/** Another way to answer, with its logo and its words. */
export function AccessRowButton(props: {
  readonly label: string;
  readonly icon: AccessIcon;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <>
      <Line />
      <View
        layout={{
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 16,
          paddingVertical: 10,
        }}
        style={{ opacity: props.disabled ? 0.5 : 1 }}
      >
        <AccessLogo icon={props.icon} size={20} />
        <Text fontSize={16} fontWeight="medium" color={theme.foreground}>
          {props.label}
        </Text>
        {props.disabled ? null : (
          <MenuOverlay
            items={[]}
            onSelect={() => {}}
            accessibilityTitle={props.label}
            onPress={props.onPress}
          />
        )}
      </View>
    </>
  );
}

/** Stands where the button was while something else has to finish. */
export function AccessWaiting(props: { readonly children: string }) {
  const theme = useTheme();
  return (
    <View
      layout={{
        minHeight: 44,
        flexShrink: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 8,
      }}
    >
      <Icon name="hourglass" size={14} color={theme.muted} />
      <Text
        fontSize={14}
        lineHeight={20}
        color={theme.muted}
        numberOfLines={0}
        layout={{ flexShrink: 1 }}
      >
        {props.children}
      </Text>
    </View>
  );
}

export function AccessSnooze(props: {
  readonly snoozed: boolean;
  readonly disabled: boolean;
  readonly onSnooze: (until: string | null) => void;
}) {
  const m = useMessages();
  const theme = useTheme();
  if (props.snoozed)
    return (
      <AccessQuietButton
        label={m(msg("Wake now"))}
        disabled={props.disabled}
        onPress={() => props.onSnooze(null)}
      />
    );
  return (
    <AccessQuietButton
      label={m(msg({ context: "verb, confirm button" })`Snooze`)}
      mark={<Icon name="clock" size={19} color={theme.muted} />}
      disabled={props.disabled}
      onPress={() =>
        void chooseCustomSnooze().then((until) => {
          if (until) props.onSnooze(until);
        })
      }
    />
  );
}

function TimeLeft({ expiresAt }: { readonly expiresAt: number }) {
  const m = useMessages();
  const theme = useTheme();
  const now = useSyncExternalStore(
    secondTick.subscribe,
    secondTick.getSnapshot,
    secondTick.getSnapshot,
  );
  const time = accessTimeLeft(expiresAt, now);
  return (
    <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name="clock" size={13} color={theme.muted} />
      <Text fontSize={14} color={theme.muted}>
        {m(msg`${{ time }} left`)}
      </Text>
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
  const theme = useTheme();
  return (
    <>
      <Line />
      <View layout={{ gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16 }}>
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Text
            fontSize={14}
            lineHeight={20}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={0}
            layout={{ flex: 1 }}
          >
            {props.heading}
          </Text>
          {props.expiresAt === undefined ? null : <TimeLeft expiresAt={props.expiresAt} />}
        </View>
        {props.number ? (
          <Text fontSize={36} fontWeight="medium" color={theme.foreground}>
            {props.number}
          </Text>
        ) : null}
        {props.children}
      </View>
    </>
  );
}

/** A label with what belongs to it. */
export function AccessLabelled(props: { readonly label: string; readonly children: ReactNode }) {
  const theme = useTheme();
  return (
    <>
      <Line />
      <View
        layout={{
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingHorizontal: 16,
          paddingVertical: 4,
        }}
      >
        <Text
          fontSize={14}
          lineHeight={20}
          color={theme.muted}
          numberOfLines={0}
          layout={{ width: 92 }}
        >
          {props.label}
        </Text>
        <View layout={{ flex: 1 }}>{props.children}</View>
      </View>
    </>
  );
}

export function AccessFact(props: {
  readonly row: AccessRow;
  readonly picked: string | undefined;
  readonly disabled: boolean;
  readonly onPick: (value: string) => void;
}) {
  const theme = useTheme();
  const { row } = props;
  const options = row.options;
  const picked = options?.find(({ value }) => value === props.picked) ?? options?.[0];
  if (!options || !picked)
    return (
      <AccessLabelled label={row.label}>
        <Text fontSize={14} lineHeight={20} color={theme.foreground} numberOfLines={0}>
          {row.value}
        </Text>
      </AccessLabelled>
    );
  return (
    <AccessLabelled label={row.label}>
      <View
        layout={{
          minHeight: 44,
          // Reaches into the row's own padding, so the row stays as it was.
          marginVertical: -2,
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: 8,
        }}
        style={{ opacity: props.disabled ? 0.6 : 1 }}
      >
        <Text
          fontSize={16}
          fontWeight="medium"
          color={theme.foreground}
          numberOfLines={0}
          layout={{ flexShrink: 1 }}
        >
          {picked.label}
        </Text>
        <Icon name="chevron.down" size={12} color={theme.muted} />
        {props.disabled ? null : (
          <MenuOverlay
            accessibilityTitle={`${row.label}, ${picked.label}`}
            items={options.map(({ value, label }) => ({
              id: value,
              title: label,
              group: "",
              on: value === picked.value,
            }))}
            onSelect={props.onPick}
          />
        )}
      </View>
    </AccessLabelled>
  );
}
