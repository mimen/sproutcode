import {
  type ForkInboxFiled,
  forkInboxFiledIn,
  type ForkInboxPlace,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { forkInboxTone } from "@t3tools/client-runtime/state/fork-inbox-list";
import { FORK_INBOX_KIND_COLORS } from "@t3tools/client-runtime/state/fork-inbox-phone";
import { forkInboxBriefingDate } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  forkInboxDueLabel,
  forkInboxDueSentence,
  forkInboxKindLabels,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkBotItemDueMs } from "@t3tools/contracts/forkBots";
import type { ForkInboxFacts } from "@t3tools/contracts/forkInboxFacts";
import { part, plural, useGT, useLocale, useMessages } from "gt-react-native";
import { View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

/** The colour a row had before its folder gave it the icon. What is not here has its category's. */
const COLOR_OF: Partial<Record<ForkInboxPlace, string>> = {
  drafts: "message",
  mass: "message",
  access: "access",
  decisions: "decision",
};
const INSTAGRAM = ["#e60076", "#f6339a"] as const;

/** What a request is, by the icon of the place it is filed in. A message shows its app. */
export function InboxKindIcon(props: { readonly of: ForkInboxFiled; readonly size?: number }) {
  const { colorScheme } = useControlTheme();
  const { category } = props.of;
  const size = props.size ?? 18;
  const shade = colorScheme === "dark" ? 1 : 0;
  if (category === "task")
    return (
      <SymbolView
        name="checkmark.square"
        size={size}
        weight="medium"
        tintColor={FORK_INBOX_KIND_COLORS[category]![shade]}
      />
    );
  const place = forkInboxFiledIn(props.of);
  const colors =
    place === "instagram"
      ? INSTAGRAM
      : (FORK_INBOX_KIND_COLORS[COLOR_OF[place] ?? category] ?? FORK_INBOX_KIND_COLORS.decision!);
  return <InboxPlaceIcon place={place} size={size} color={colors[shade]} />;
}

export function InboxReportIcon() {
  return (
    <SymbolView name="doc.text" size={18} weight="medium" tintColorClassName="accent-icon-muted" />
  );
}

/** "2 requests", for what a report has open. */
export function useInboxRequestCount() {
  const gt = useGT();
  return (count: number) =>
    gt`${plural({ count }, { one: part`${{ count }} request`, other: part`${{ count }} requests` })}`;
}

export const useInboxKinds = () => forkInboxKindLabels(useMessages());

export function useInboxTime() {
  const locale = useLocale();
  return (iso: string) =>
    new Date(iso).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
}

/** When something happened: the time today, the day before that. */
export function useInboxMoment(nowMs: number) {
  const locale = useLocale();
  const formatTime = useInboxTime();
  return (iso: string) =>
    new Date(iso).toDateString() === new Date(nowMs).toDateString()
      ? formatTime(iso)
      : forkInboxBriefingDate(iso, { nowMs, locale });
}

/** The date of a request as the bar of its page says it. */
export function useInboxDueHeading(nowMs: number) {
  const m = useMessages();
  const locale = useLocale();
  const formatTime = useInboxTime();
  return (due: string | undefined, expired = false) =>
    due === undefined
      ? {}
      : {
          when: forkInboxDueSentence(due, { nowMs, locale, formatTime, m, expired }),
          tone: expired ? ("far" as const) : forkInboxTone(due, nowMs),
        };
}

const TONES = {
  late: ["text-danger-foreground", "accent-danger-foreground"],
  soon: ["text-warning-foreground", "accent-warning-foreground"],
  far: ["text-foreground-muted", "accent-foreground-muted"],
} as const;

export function InboxDue(props: {
  readonly due: string;
  readonly nowMs: number;
  /** Under the title, with room for the day and the time. */
  readonly full?: boolean;
  /** Closed because the date passed. */
  readonly expired?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const { due, nowMs, full } = props;
  const date = forkInboxDueLabel(due, { nowMs, full, locale, formatTime: useInboxTime(), m });
  const passed = forkBotItemDueMs(due) < nowMs;
  const [text, accent] = TONES[forkInboxTone(due, nowMs)];
  return (
    <View className="flex-row items-center gap-1">
      {full ? (
        <SymbolView name="hourglass" size={12} weight="medium" tintColorClassName={accent} />
      ) : null}
      <AppText textRole="footnote" className={cn("tabular-nums", full && "font-t3-medium", text)}>
        {props.expired
          ? gt`Expired ${{ date }}`
          : full && passed && forkInboxTone(due, nowMs) === "late" && date !== gt`Today`
            ? gt`Was due ${{ date }}`
            : date}
      </AppText>
    </View>
  );
}

export function InboxQuick(props: { readonly label?: boolean }) {
  const gt = useGT();
  return (
    <View
      accessible
      accessibilityLabel={gt`Quick`}
      className="min-h-[19px] flex-row items-center gap-1.5"
    >
      <View className="opacity-70">
        <SymbolView name="bolt.fill" size={12} tintColorClassName="accent-foreground" />
      </View>
      {props.label ? (
        <AppText textRole="footnote" className="text-foreground-muted">{gt`Quick`}</AppText>
      ) : null}
    </View>
  );
}

export function InboxWaiting(props: {
  readonly waiting: NonNullable<ForkInboxFacts["waiting"]>;
  readonly full?: boolean;
}) {
  const { who } = props.waiting;
  return (
    <View className="shrink flex-row items-center gap-1">
      <SymbolView
        name="person"
        size={13}
        weight="medium"
        tintColorClassName="accent-foreground-muted"
      />
      <AppText textRole="footnote" numberOfLines={1} className="shrink text-foreground-muted">
        {props.full ? who : who.split(" ")[0]}
      </AppText>
    </View>
  );
}

/** The facts under an item's title. */
export function InboxFactLine(props: {
  readonly due: string | undefined;
  readonly facts: Pick<ForkInboxFacts, "afterDue" | "waiting" | "quick"> | undefined;
  readonly nowMs: number;
  readonly expired?: boolean;
  /** The date itself is beside the title. */
  readonly dated?: boolean;
}) {
  const { due, facts, nowMs, dated } = props;
  if (!(dated ? facts?.afterDue : due) && !facts?.waiting && !facts?.quick) return null;
  return (
    <View className="flex-row flex-wrap items-center gap-x-4 gap-y-0.5">
      {due ? (
        <View className="flex-row flex-wrap items-center gap-x-2">
          {dated ? null : (
            <InboxDue full due={due} nowMs={nowMs} expired={props.expired === true} />
          )}
          {facts?.afterDue ? (
            <AppText textRole="footnote" className="text-foreground-muted">
              {facts.afterDue}
            </AppText>
          ) : null}
        </View>
      ) : null}
      {facts?.waiting ? <InboxWaiting full waiting={facts.waiting} /> : null}
      {facts?.quick ? <InboxQuick label /> : null}
    </View>
  );
}
