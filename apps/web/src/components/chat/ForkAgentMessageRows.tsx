// fork: agent-messages. What agents send each other, drawn quieter than what the user says.
import {
  type ForkAgentMessage,
  forkAgentPreview,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { part, plural, T, useGT, useMessages } from "gt-react";
import {
  ArrowDownLeftIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  FileIcon,
  MessagesSquareIcon,
} from "lucide-react";
import { Fragment, type ReactNode, use, useLayoutEffect, useState } from "react";

import { useAssetUrls } from "../../assets/assetUrls";
import { SideThreadsOpenContext } from "../../hooks/useSideThreadTrigger";
import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";
import { selectMessageImageResources } from "../../session-logic";
import { textDirection } from "../../textDirection";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "../../timestampFormat";
import {
  type ChatFileAttachment,
  type ChatMessage,
  isFileAttachment,
  isImageAttachment,
} from "../../types";
import ChatMarkdown from "../ChatMarkdown";
import { AttachmentImage } from "../media/AttachmentImage";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { buildExpandedImagePreview, type ExpandedImagePreview } from "./ExpandedImagePreview";
import { ForkAgentIcon, ForkAgentName, useForkAgentName } from "./ForkAgentIdentity";
import type { ForkAgentRow } from "./forkAgentTimeline";
import { ForkAgentViewContext, toggleForkStretch } from "./forkAgentView";
import { findRevealRef } from "./markdownFindContext";
import { TimelineRowCtx } from "./timelineRowContext";
import { WorkLogButton } from "./WorkLog";

const FOCUS_RING =
  "rounded outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Content cut off at `height` px with a fade, unless little more than that is left. */
function Folded({ height, children }: { readonly height: number; readonly children: ReactNode }) {
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const [isTall, setIsTall] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const revealRef = findRevealRef(() => setIsOpen(true));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- how tall the text is depends on the laid-out DOM
  useLayoutEffect(
    () =>
      content
        ? observeResize(content, () => setIsTall(content.offsetHeight > height + 32))
        : undefined,
    [content, height],
  );
  const isFolded = isTall && !isOpen;
  return (
    <>
      <div
        ref={revealRef}
        data-thread-find-fold={isFolded ? "" : undefined}
        className={cn("wrap-anywhere", isFolded && "overflow-hidden mask-b-from-35% mask-b-to-90%")}
        style={isFolded ? { maxHeight: height } : undefined}
      >
        <div ref={setContent}>{children}</div>
      </div>
      {isTall ? (
        <button
          type="button"
          aria-expanded={isOpen}
          data-scroll-anchor-ignore
          onClick={() => setIsOpen(!isOpen)}
          className={cn(
            FOCUS_RING,
            "mt-1 text-xs font-medium text-muted-foreground hover:text-foreground",
          )}
        >
          {isOpen ? <T>Show less</T> : <T>Show more</T>}
        </button>
      ) : null}
    </>
  );
}

export interface ForkAgentTextContext {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | undefined;
  readonly timestampFormat: TimestampFormat;
  readonly onImageExpand: (preview: ExpandedImagePreview) => void;
  readonly onFileOpen: (file: ChatFileAttachment) => void;
}

function AgentAttachments({
  attachments,
  context,
}: {
  readonly attachments: NonNullable<ChatMessage["attachments"]>;
  readonly context: ForkAgentTextContext;
}) {
  const gt = useGT();
  const resources = selectMessageImageResources(attachments);
  const urls = useAssetUrls(context.environmentId, resources);
  const images = attachments.filter(isImageAttachment).flatMap((image) => {
    const index = resources.findIndex(({ attachmentId }) => attachmentId === image.id);
    const previewUrl = urls[index] ?? image.previewUrl;
    return previewUrl ? [{ ...image, previewUrl }] : [];
  });
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      {images.map((image) => (
        <button
          key={image.id}
          type="button"
          aria-label={gt`Preview ${{ label: image.name }}`}
          className={cn(FOCUS_RING, "cursor-zoom-in")}
          onClick={() => {
            const preview = buildExpandedImagePreview(images, image.id);
            if (preview) context.onImageExpand(preview);
          }}
        >
          <AttachmentImage
            name={image.name}
            mimeType={image.mimeType}
            src={image.previewUrl}
            alt={image.name}
            className="h-24 max-w-full rounded-lg object-contain"
          />
        </button>
      ))}
      {attachments.filter(isFileAttachment).map((file) => (
        <button
          key={file.id}
          type="button"
          aria-label={gt`Preview ${{ label: file.name }}`}
          onClick={() => context.onFileOpen(file)}
          className={cn(
            FOCUS_RING,
            "flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground",
          )}
        >
          <FileIcon aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{file.name}</span>
        </button>
      ))}
    </div>
  );
}

export function ForkAgentText({
  message,
  attachments = message.attachments,
  height,
  context,
}: {
  readonly message: ForkAgentMessage;
  readonly attachments?: ChatMessage["attachments"];
  readonly height: number;
  readonly context: ForkAgentTextContext;
}) {
  return (
    <Folded height={height}>
      {/* Find counts only what came in: the server does not search a tool call. */}
      <div data-thread-find-text={message.direction === "in" ? "true" : undefined}>
        <ChatMarkdown
          text={message.text}
          cwd={context.cwd}
          lineBreaks
          parseRawHtml={false}
          className="text-sm"
        />
      </div>
      {attachments?.length ? (
        <AgentAttachments attachments={attachments} context={context} />
      ) : null}
    </Folded>
  );
}

export function ForkAgentTime(props: {
  readonly at: string;
  readonly timestampFormat: TimestampFormat;
}) {
  const m = useMessages();
  if (props.at === "") return null;
  return (
    <SharedTooltipTrigger
      render={
        <time dateTime={props.at} className="shrink-0 text-xs text-muted-foreground tabular-nums" />
      }
      label={formatChatTimestampTooltip(props.at, props.timestampFormat, m)}
    >
      {formatDayAwareTimestamp(props.at, props.timestampFormat, undefined, undefined, m)}
    </SharedTooltipTrigger>
  );
}

export const ForkNotDelivered = () => (
  <span className="flex shrink-0 items-center gap-1 text-xs text-destructive">
    <CircleAlertIcon aria-hidden className="size-3.5" />
    <T>Not delivered</T>
  </span>
);

function AgentMessageRow({ row }: { row: Extract<ForkAgentRow, { kind: "fork-agent-message" }> }) {
  const ctx = use(TimelineRowCtx);
  const view = use(ForkAgentViewContext);
  const gt = useGT();
  const canOpenThreads = use(SideThreadsOpenContext);
  const { message, first, last, compact } = row;
  const { peer } = message;
  const name = useForkAgentName(peer, ctx.activeThreadEnvironmentId);
  // A row that scrolls far away unmounts, so what is open is kept beside the opened tool calls.
  const { expandedEntries } = ctx.workGroupViewState;
  const [isOpened, setIsOpened] = useState(() => expandedEntries.has(row.id));
  const setOpened = (next: boolean) => {
    ctx.onToggleWorkEntry(row.id);
    if (next) expandedEntries.add(row.id);
    else expandedEntries.delete(row.id);
    setIsOpened(next);
  };
  const revealRef = findRevealRef(() => setOpened(true));
  const isSent = message.direction === "out";
  const Arrow = isSent ? ArrowUpRightIcon : ArrowDownLeftIcon;
  const Chevron = isOpened ? ChevronUpIcon : ChevronDownIcon;
  const isLine = compact && !isOpened;
  const openConversation = view?.openConversation;
  const openPeer = openConversation
    ? () => openConversation(peer.key, String(message.itemId))
    : canOpenThreads && peer.ref
      ? () => ctx.onOpenThread(peer.ref!.threadId, peer.ref!.environmentId)
      : null;
  const label = (
    <span dir={textDirection(name)} className="truncate group-hover/name:underline">
      {name}
    </span>
  );
  const preview = (className: string) => (
    // The chevron is the same toggle for the keyboard and for screen readers.
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      onClick={() => setOpened(true)}
      className={cn("min-w-0 truncate text-start text-sm text-muted-foreground", className)}
    >
      {forkAgentPreview(message.text, name)}
    </button>
  );
  return (
    <div
      data-fork-agent-message={message.direction}
      className={cn(
        "border-x border-t border-foreground/18 px-3.5",
        isLine ? "py-2" : "pt-2.5 pb-3",
        isSent && "bg-foreground/2 dark:bg-foreground/5",
        first && "rounded-t-xl",
        last && "rounded-b-xl border-b",
      )}
    >
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <Arrow aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span
          className={cn(
            "flex min-w-0 items-center gap-1.5",
            isLine ? "max-md:flex-1 md:max-w-72 md:shrink-0" : "flex-1",
          )}
        >
          <span className="shrink-0 text-muted-foreground">
            {isSent
              ? gt({ context: "before the agent a message was sent to" })`To`
              : gt({ context: "before the agent a message came from" })`From`}
          </span>
          <ForkAgentIcon threadRef={peer.ref} />
          {openPeer ? (
            <button
              type="button"
              onClick={openPeer}
              className={cn(
                FOCUS_RING,
                "group/name flex min-w-0 cursor-pointer items-center gap-0.5 font-medium",
              )}
            >
              {label}
              <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          ) : (
            <span className="flex min-w-0 font-medium">{label}</span>
          )}
        </span>
        {isLine ? preview("flex-1 max-md:hidden") : null}
        {message.failed ? <ForkNotDelivered /> : null}
        <ForkAgentTime at={message.at} timestampFormat={ctx.timestampFormat} />
        {compact ? (
          <button
            type="button"
            aria-expanded={isOpened}
            aria-label={isOpened ? gt`Close message` : gt`Open message`}
            onClick={() => setOpened(!isOpened)}
            className={cn(
              FOCUS_RING,
              "relative shrink-0 text-muted-foreground after:absolute after:-inset-2",
            )}
          >
            <Chevron aria-hidden className="size-3.5" />
          </button>
        ) : null}
      </div>
      {isLine ? <div className="flex ps-6 md:hidden">{preview("flex-1")}</div> : null}
      {/* Find reads the DOM, so a message it can match stays mounted but hidden. */}
      {!isLine || ctx.findActive ? (
        <div ref={revealRef} hidden={isLine} className="ps-6 pt-1">
          <ForkAgentText
            message={message}
            attachments={row.attachments}
            height={compact ? 320 : 72}
            context={{
              environmentId: ctx.activeThreadEnvironmentId,
              cwd: ctx.markdownCwd,
              timestampFormat: ctx.timestampFormat,
              onImageExpand: ctx.onImageExpand,
              onFileOpen: ctx.onFileOpen,
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

const MAX_ICONS = 3;

/** Where Just me left something out: who was talking and how much. */
function StretchRow({ row }: { row: Extract<ForkAgentRow, { kind: "fork-agent-stretch" }> }) {
  const ctx = use(TimelineRowCtx);
  const view = use(ForkAgentViewContext);
  const gt = useGT();
  const { peers, count, state } = row;
  const isEnd = state === "end";
  const Chevron = isEnd ? ChevronUpIcon : state === "open" ? ChevronDownIcon : ChevronRightIcon;
  const onToggle = () => {
    if (!view) return;
    // Closed from below, what follows stays where it is.
    const list = isEnd ? ctx.listRef.current?.getState() : undefined;
    const index = list?.indexByKey(row.id);
    const next = index === undefined ? undefined : (list?.data[index + 1] as { id: string });
    ctx.onToggleWorkEntry(next?.id ?? row.id);
    toggleForkStretch(view.threadKey, row.stretchId);
  };
  return (
    <div
      data-fork-agent-stretch={state}
      className={cn(
        "border-border/60",
        isEnd ? "border-t pt-1" : state === "open" ? "border-b pb-1" : undefined,
      )}
    >
      <WorkLogButton
        aria-expanded={state !== "closed"}
        onClick={onToggle}
        icon={
          isEnd ? (
            <MessagesSquareIcon aria-hidden className="size-4 text-icon-muted" />
          ) : (
            <span className="flex items-center gap-1">
              {peers.slice(0, MAX_ICONS).map((peer) => (
                <ForkAgentIcon key={peer.key} threadRef={peer.ref} />
              ))}
            </span>
          )
        }
        wrapLabel
        label={
          isEnd
            ? gt`${plural({ count }, { one: "Hide 1 message", other: part`Hide ${{ count }} messages` })}`
            : peers.map((peer, index) => (
                <Fragment key={peer.key}>
                  {index === 0 ? null : ", "}
                  <ForkAgentName peer={peer} environmentId={ctx.activeThreadEnvironmentId} />
                </Fragment>
              ))
        }
        trailing={
          <span className="flex h-6 shrink-0 items-center gap-1.5 ps-3 text-muted-foreground tabular-nums">
            {isEnd
              ? null
              : gt`${plural({ count }, { one: "1 message", other: part`${{ count }} messages` })}`}
            <Chevron aria-hidden className="size-3.5" />
          </span>
        }
      />
    </div>
  );
}

export function ForkAgentTimelineRow({ row }: { row: ForkAgentRow }) {
  const joinsNext = row.kind === "fork-agent-message" && !row.last;
  return (
    <div
      className={joinsNext ? undefined : "pb-2"}
      data-timeline-row-id={row.id}
      data-timeline-row-kind={row.kind}
      data-message-id={
        row.kind === "fork-agent-message" ? (row.message.messageId ?? undefined) : undefined
      }
    >
      {row.kind === "fork-agent-message" ? (
        <AgentMessageRow key={row.id} row={row} />
      ) : (
        <StretchRow key={row.id} row={row} />
      )}
    </div>
  );
}
