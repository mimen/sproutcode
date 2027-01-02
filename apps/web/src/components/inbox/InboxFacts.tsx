import {
  type ForkInboxFiled,
  forkInboxFiledIn,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { forkInboxTone } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxDueLabel,
  forkInboxDueSentence,
  forkInboxKindLabels,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkBotItemDueMs } from "@t3tools/contracts/forkBots";
import type { ForkInboxFacts } from "@t3tools/contracts/forkInboxFacts";
import { useGT, useLocale, useMessages } from "gt-react";
import { HourglassIcon, UserIcon, ZapIcon } from "lucide-react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatShortTimestamp } from "../../timestampFormat";
import { ForkRequestIcon } from "../chat/ForkRequestIdentity";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

/** What a request is, by the icon of the place it is filed in. A message shows its app. */
export function InboxKindIcon(props: { of: ForkInboxFiled; className?: string }) {
  const className = cn("size-4 shrink-0", props.className);
  if (props.of.category === "task") return <ForkRequestIcon kind="task" className={className} />;
  return <InboxPlaceIcon colored place={forkInboxFiledIn(props.of)} className={className} />;
}

export const useInboxKinds = () => forkInboxKindLabels(useMessages());

const TONES = {
  late: "text-destructive-foreground",
  soon: "text-warning-foreground",
  far: "text-muted-foreground",
};

export function InboxDue(props: {
  due: string;
  nowMs: number;
  /** On the open request, as a sentence. */
  full?: boolean;
  /** Closed because the date passed. */
  expired?: boolean;
}) {
  const m = useMessages();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { due, nowMs } = props;
  const options = {
    nowMs,
    locale,
    formatTime: (iso: string) => formatShortTimestamp(iso, timestampFormat),
    m,
  };
  const passed = forkBotItemDueMs(due) < nowMs;
  const tone = forkInboxTone(due, nowMs);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center tabular-nums",
        "gap-1",
        // What is due today is only late once it has passed.
        props.full && !passed ? TONES[tone === "late" ? "soon" : "far"] : TONES[tone],
      )}
    >
      {!props.full && <HourglassIcon aria-hidden className="size-3 shrink-0" />}
      {props.full
        ? forkInboxDueSentence(due, { ...options, expired: props.expired === true })
        : forkInboxDueLabel(due, options)}
    </span>
  );
}

export function InboxQuick(props: { className?: string }) {
  const gt = useGT();
  return (
    <ZapIcon
      aria-label={gt`Quick`}
      className={cn("size-3 shrink-0 fill-current text-foreground/70", props.className)}
    />
  );
}

export function InboxWaiting(props: {
  waiting: NonNullable<ForkInboxFacts["waiting"]>;
  full?: boolean;
}) {
  const { who } = props.waiting;
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-muted-foreground">
      <UserIcon aria-hidden className="size-3 shrink-0" />
      <span dir="auto" className="truncate">
        {props.full ? who : who.split(" ")[0]}
      </span>
    </span>
  );
}
