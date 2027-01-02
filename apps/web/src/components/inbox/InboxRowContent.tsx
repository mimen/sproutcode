import {
  type ForkInboxRowIcon,
  type ForkInboxRowView,
  forkInboxRowView,
} from "@t3tools/client-runtime/state/fork-inbox-row";
import { forkInboxPlaceColor } from "@t3tools/client-runtime/state/fork-inbox-folders";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useLocale, useMessages } from "gt-react";
import {
  CheckIcon,
  CircleDashedIcon,
  ImagesIcon,
  type LucideIcon,
  PlayIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatShortTimestamp } from "../../timestampFormat";
import { AccessLogo } from "../chat/ForkAccessSurface";
import { kindTone } from "./InboxPlaceIcon";
import { PaymentIcon } from "./InboxServiceIcon";
import { useInboxPreview } from "./useInboxPreview";

const ICONS: Record<ForkInboxRowIcon, readonly [LucideIcon, string]> = {
  passed: [CheckIcon, "text-success-foreground"],
  failed: [TriangleAlertIcon, ""],
  running: [CircleDashedIcon, ""],
  pictures: [ImagesIcon, ""],
  video: [PlayIcon, "fill-current"],
};

function Note({ note }: { note: NonNullable<ForkInboxRowView["tail"]> }) {
  const [Icon, tone] = note.icon ? ICONS[note.icon] : [];
  return (
    <span className="flex shrink-0 items-center gap-1 tabular-nums">
      {Icon && <Icon aria-hidden className={cn("size-3 shrink-0", tone)} />}
      {note.text}
    </span>
  );
}

/** The color of its tile, dark enough to read at this size. */
const TILE_DAY = { color: "color-mix(in oklab, currentColor 60%, var(--foreground))" } as const;

/** The first picture of a request. Lines off the screen are not drawn, so they load none. */
function Preview(props: {
  environmentId: EnvironmentId;
  preview: NonNullable<ForkInboxRowView["preview"]>;
}) {
  const { src, failed } = useInboxPreview(props.environmentId, props.preview);
  const [isBroken, setBroken] = useState(false);
  if (isBroken || failed) return null;
  return (
    <span className="h-10.5 w-15 shrink-0 self-center overflow-hidden rounded-md bg-muted">
      {src && (
        <img
          src={src}
          alt=""
          decoding="async"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      )}
    </span>
  );
}

export function useInboxRowView(
  entry: ForkInboxEntry,
  options: { own: boolean; logos: boolean; nowMs: number },
) {
  const m = useMessages();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  return forkInboxRowView(entry, {
    ...options,
    locale,
    m,
    formatTime: (iso) => formatShortTimestamp(iso, timestampFormat),
  });
}

/**
 * The two lines of a request, as high without a detail as with one. The right edge keeps its room,
 * so an amount or a time is never cut for a long title.
 */
export function InboxRowContent(props: {
  entry: ForkInboxEntry;
  view: ForkInboxRowView;
  /** Whose it is, where the line has no words of its own. */
  source: ReactNode;
  /** That it did not go out or its bot has it, which matters more than what it is about. */
  state: ReactNode;
  /** When it is due, or who waits for it. */
  due: ReactNode;
  quick: ReactNode;
}) {
  const { entry, view, source, state, due, quick } = props;
  const { fact, tile, preview, method, lead, tail } = view;
  const isPictured = !state && (tile !== undefined || preview !== undefined);
  // An age is only worth the corner while nothing is due.
  const corner = state || (fact && (fact.strong || !due || fact.icon) ? <Fact fact={fact} /> : due);
  const beneath = corner === due ? null : due;
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="truncate leading-5 font-medium">
          {view.title}
        </span>
        <span className="flex h-5 min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span
            className={cn(
              "flex min-w-0 items-center gap-1",
              view.careful && "font-medium text-foreground",
            )}
          >
            {view.careful && <TriangleAlertIcon aria-hidden className="size-3 shrink-0" />}
            <span dir="auto" className="truncate">
              {view.detail ?? (
                <>
                  {lead && `${lead} · `}
                  {source}
                  {tail && !tail.icon && ` · ${tail.text}`}
                </>
              )}
            </span>
          </span>
          {tail && (tail.icon || view.detail) && <Note note={tail} />}
          {isPictured && quick}
        </span>
      </span>
      {isPictured ? (
        <>
          {due && <span className="flex h-5 shrink-0 items-center self-end text-xs">{due}</span>}
          {tile ? (
            <span
              style={kindTone(forkInboxPlaceColor("scheduling"))}
              className="flex h-10.5 w-17.5 shrink-0 flex-col items-center justify-center self-center rounded-md bg-current/12 text-xs leading-4 font-medium tabular-nums"
            >
              <span style={TILE_DAY}>{tile.day}</span>
              {tile.time && <span className="text-foreground">{tile.time}</span>}
            </span>
          ) : (
            <Preview
              key={preview!.attachmentId}
              preview={preview!}
              environmentId={entry.environmentId}
            />
          )}
        </>
      ) : (
        <span className="flex max-w-36 shrink-0 flex-col items-end text-xs">
          <span className="flex h-5 max-w-full items-center">{corner}</span>
          <span className="flex h-5 items-center gap-2">
            {quick}
            {beneath}
            {method && <PaymentIcon method={method} link={undefined} />}
          </span>
        </span>
      )}
    </>
  );
}

const Fact = ({ fact }: { fact: NonNullable<ForkInboxRowView["fact"]> }) => (
  <span
    className={cn(
      "whitespace-nowrap tabular-nums",
      fact.strong ? "text-sm font-medium text-foreground" : "text-muted-foreground",
    )}
  >
    <Note note={fact} />
  </span>
);

/** In front of a line of Access: whose sign-in it is. Without a logo its room stays empty. */
export const InboxRowLogo = ({ logo }: Pick<ForkInboxRowView, "logo">) =>
  logo ? <AccessLogo icon={logo} className="size-4" /> : null;
