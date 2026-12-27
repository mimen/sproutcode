import { forkInboxTone } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  forkInboxDueLabel,
  forkInboxDueSentence,
  forkInboxKindLabels,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkBotItemDueMs } from "@t3tools/contracts/forkBots";
import type { ForkInboxFacts } from "@t3tools/contracts/forkInboxFacts";
import { useGT, useLocale, useMessages } from "gt-react";
import {
  CalendarDaysIcon,
  ClockIcon,
  EyeIcon,
  HourglassIcon,
  SendIcon,
  SquareTerminalIcon,
  UserIcon,
  ZapIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatShortTimestamp } from "../../timestampFormat";
import { COMMA_DRAFT_ICON } from "../chat/CommaDraftRecipient";
import { ForkRequestIcon, type RequestKind } from "../chat/ForkRequestIdentity";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";

type KindIcon = ComponentType<{ className?: string }>;
/** Question, credential and task look as they do in a thread. The rest follow their lead. */
const ICONS: Record<string, { readonly icon: KindIcon; readonly tone: string }> = {
  message: { icon: SendIcon, tone: "text-primary" },
  date: { icon: CalendarDaysIcon, tone: "text-sky-500" },
  code: { icon: PullRequestGlyph.pullRequest, tone: "text-success" },
  command: { icon: SquareTerminalIcon, tone: "text-muted-foreground" },
  review: { icon: EyeIcon, tone: "text-fuchsia-500" },
};
const REQUESTS: Record<string, RequestKind> = { access: "auth", task: "task" };

/** What kind of request it is. A message shows the app it goes out through. */
export function InboxKindIcon(props: {
  category: string;
  via?: string | undefined;
  className?: string;
}) {
  const className = cn("size-4 shrink-0", props.className);
  const App = props.via && (COMMA_DRAFT_ICON as Record<string, KindIcon>)[props.via];
  if (App) return <App aria-hidden className={className} />;
  const kind = ICONS[props.category];
  if (!kind)
    return <ForkRequestIcon kind={REQUESTS[props.category] ?? "question"} className={className} />;
  return <kind.icon aria-hidden className={cn(className, kind.tone)} />;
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
  const Icon = props.full ? ClockIcon : HourglassIcon;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center tabular-nums",
        props.full ? "gap-1.5" : "gap-1",
        props.full && !passed ? "text-muted-foreground" : TONES[forkInboxTone(due, nowMs)],
      )}
    >
      <Icon aria-hidden className={cn("shrink-0", props.full ? "size-3.5" : "size-3")} />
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
