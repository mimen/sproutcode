import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  forkMediaKind,
  type ForkMediaKind,
  type ForkMediaPiece,
} from "@t3tools/contracts/forkMedia";
import { formatBytes } from "@t3tools/shared/formatBytes";
import { useGT } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  ImageOffIcon,
  MaximizeIcon,
  MessageSquareTextIcon,
  PlayIcon,
  RotateCwIcon,
} from "lucide-react";
import { type KeyboardEvent, type ReactNode, type RefObject, useRef, useState } from "react";

import { useAssetUrlRefresh, useAssetUrls, useAssetUrlState } from "../../assets/assetUrls";
import { cn } from "../../lib/utils";
import { ExpandedImageDialog } from "../chat/ExpandedImageDialog";
import { HtmlRenderFrame } from "../chat/HtmlRenderFrame";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";

interface Piece {
  readonly kind: ForkMediaKind;
  readonly attachmentId: string;
  readonly piece: ForkMediaPiece;
}
type Shown = Piece & { readonly environmentId: EnvironmentId };

const fileResource = ({ piece, attachmentId }: Piece) => ({
  _tag: "attachment" as const,
  attachmentId,
  ...(piece.name ? { fileName: piece.name } : {}),
  ...(piece.mimeType ? { mimeType: piece.mimeType } : {}),
  disposition: "inline" as const,
});
const nameOf = ({ piece }: Piece) => piece.alt ?? piece.name ?? "";

/** The first link to a file, since a renewed one would load it all over. `renew` asks for another. */
function useFile(shown: Shown) {
  const resource = fileResource(shown);
  const state = useAssetUrlState(shown.environmentId, resource);
  const refresh = useAssetUrlRefresh(shown.environmentId, resource);
  const [src, setSrc] = useState<string | null>(null);
  if (src === null && state._tag === "Success") setSrc(state.url);
  return {
    src,
    failed: src === null && state._tag === "Failure",
    renew: async () => {
      const url = await refresh().catch(() => null);
      if (url !== null) setSrc(url);
      return url !== null;
    },
  };
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function Failed(props: { text: string; onRetry: () => Promise<void> }) {
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  return (
    <div
      role="alert"
      className="flex max-w-full flex-col items-center gap-3 p-4 text-center text-sm text-muted-foreground"
    >
      <span className="inline-flex items-center gap-1.5">
        <ImageOffIcon aria-hidden className="size-4 shrink-0" />
        {props.text}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void props.onRetry().finally(() => setBusy(false));
        }}
      >
        <RotateCwIcon />
        {gt({ context: "verb, loads the file again" })`Retry`}
      </Button>
    </div>
  );
}

function StagePicture(
  props: Shown & { /** As tall as it is, in a pair. */ isOwnHeight?: boolean },
) {
  const gt = useGT();
  const { src, failed, renew } = useFile(props);
  const [broken, setBroken] = useState<string | null>(null);
  if (failed || (src !== null && broken === src))
    return (
      <Failed
        text={gt`This picture could not be loaded.`}
        onRetry={async () => void ((await renew()) && setBroken(null))}
      />
    );
  if (src === null) return <Skeleton className={props.isOwnHeight ? "h-52 w-full" : "size-full"} />;
  return (
    <img
      src={src}
      alt={nameOf(props)}
      onError={() => setBroken(src)}
      className={cn(
        "max-w-full object-contain",
        props.isOwnHeight ? "max-h-[60dvh]" : "max-h-full",
      )}
    />
  );
}

function NoteMark() {
  return (
    <span
      aria-hidden
      className="absolute end-0.5 top-0.5 flex size-4.5 items-center justify-center rounded-full bg-background text-message-action shadow-sm"
    >
      <MessageSquareTextIcon className="size-3" strokeWidth={2.25} />
    </span>
  );
}

/** Two pictures are there to be compared, such as before and after, so both are in sight. */
function Pair(props: {
  pieces: readonly Shown[];
  marked: ReadonlySet<number> | undefined;
  /** Under the one it is about. */
  note: { readonly at: number; readonly text: ReactNode };
  onOpen: (at: number) => void;
}) {
  const gt = useGT();
  return (
    <div className="hidden grid-cols-2 grid-rows-[1fr_auto] @2xl/media:grid">
      {props.pieces.map((one, index) => (
        // The rows are shared, so a longer caption under one does not move its picture.
        <figure
          key={one.attachmentId}
          className="row-span-2 grid min-w-0 grid-rows-subgrid not-first:border-s"
        >
          <div className="relative flex min-h-40 items-start justify-center overflow-hidden bg-muted/60">
            <StagePicture {...one} isOwnHeight />
            <span className="absolute end-3 top-3">
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={gt`Full screen, picture ${{ number: index + 1 }}`}
                onClick={() => props.onOpen(index)}
              >
                <MaximizeIcon />
              </Button>
            </span>
          </div>
          <figcaption className="flex flex-col gap-1.5 border-t px-4 py-2.5 text-sm">
            <span className="flex items-start gap-2">
              <span
                dir="auto"
                className="min-w-0 flex-1 text-pretty wrap-anywhere text-muted-foreground"
              >
                {nameOf(one)}
              </span>
              {props.marked?.has(index) && (
                <MessageSquareTextIcon
                  aria-label={gt`Has a note`}
                  className="mt-0.5 size-4 shrink-0 text-message-action"
                />
              )}
            </span>
            {index === props.note.at && props.note.text}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

/**
 * The one player. How far each video got is kept by the viewer, so turning away and back, or a link
 * that ran out in the middle, goes on at the same second.
 */
function StageVideo(
  props: Shown & {
    player: RefObject<HTMLVideoElement | null>;
    onElement: (video: HTMLVideoElement | null) => void;
    seconds: Map<string, number>;
  },
) {
  const { attachmentId, piece, player, onElement, seconds } = props;
  const gt = useGT();
  const { src, failed, renew } = useFile(props);
  const [isBroken, setIsBroken] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [isStarted, setIsStarted] = useState(false);
  const [length, setLength] = useState<number | null>(null);
  const attach = (video: HTMLVideoElement) => {
    onElement(video);
    return () => {
      onElement(null);
      video.pause();
      // Pausing leaves the download open. React can attach the same element again at once.
      queueMicrotask(() => {
        if (video.isConnected) return;
        video.removeAttribute("src");
        video.load();
      });
    };
  };
  if (failed || isBroken)
    return (
      <Failed
        text={gt`This video could not be loaded.`}
        onRetry={async () => {
          if (!(await renew())) return;
          setAttempt((count) => count + 1);
          setIsBroken(false);
        }}
      />
    );
  if (src === null) return <Skeleton className="size-full" />;
  const facts = [
    length === null ? null : clock(length),
    piece.bytes === undefined ? null : formatBytes(piece.bytes),
  ].filter(Boolean);
  return (
    <>
      <video
        key={attempt}
        ref={attach}
        src={src}
        aria-label={nameOf(props)}
        controls={isStarted}
        // The viewer has that button.
        controlsList="nofullscreen"
        playsInline
        preload="metadata"
        className="size-full object-contain"
        onLoadedMetadata={({ currentTarget: video }) => {
          if (Number.isFinite(video.duration)) setLength(video.duration);
          // Zero also makes WebKit draw the first picture.
          video.currentTime = seconds.get(attachmentId) ?? 0;
          if (isStarted) void video.play().catch(() => undefined);
        }}
        onPlay={() => setIsStarted(true)}
        onTimeUpdate={({ currentTarget }) => {
          if (currentTarget.currentTime > 0) seconds.set(attachmentId, currentTarget.currentTime);
        }}
        onEnded={() => seconds.delete(attachmentId)}
        onError={() => setIsBroken(true)}
      />
      {!isStarted && (
        <button
          type="button"
          aria-label={gt`Play ${{ name: nameOf(props) }}`}
          className="absolute inset-0 flex cursor-pointer items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          onClick={() => void player.current?.play().catch(() => undefined)}
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-black/55 text-white">
            <PlayIcon aria-hidden className="ms-0.5 size-6 fill-current" />
          </span>
          {facts.length > 0 && (
            <span className="absolute start-3 bottom-3 rounded-md bg-black/65 px-2 py-1 text-xs text-white tabular-nums">
              {facts.join(" · ")}
            </span>
          )}
        </button>
      )}
    </>
  );
}

/** A small one in the strip. A video shows its first picture, and no player runs for it. */
function Small(props: Shown) {
  const { src, failed } = useFile(props);
  const { kind } = props;
  const [isBroken, setIsBroken] = useState(false);
  return (
    <span aria-hidden className="flex size-full items-center justify-center bg-muted">
      {kind === "page" ? (
        <FileTextIcon className="size-5 text-muted-foreground" />
      ) : failed || isBroken ? (
        <ImageOffIcon className="size-5 text-muted-foreground" />
      ) : src === null ? null : kind === "picture" ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setIsBroken(true)}
          className="size-full object-cover"
        />
      ) : (
        <>
          <video
            src={`${src}#t=0.1`}
            muted
            playsInline
            preload="metadata"
            tabIndex={-1}
            onError={() => setIsBroken(true)}
            className="pointer-events-none size-full object-cover"
          />
          <PlayIcon className="absolute inset-0 m-auto size-4 fill-white text-white drop-shadow" />
        </>
      )}
    </span>
  );
}

/**
 * Pictures, videos and pages in the order they were sent: one of them large, the rest in a strip.
 * Whoever shows it knows which one is on screen, so that words about it can go with that one.
 */
export function InboxMediaViewer(props: {
  media: readonly ForkMediaPiece[];
  environmentId: EnvironmentId;
  threadRef: ScopedThreadRef;
  /** The piece on screen, from zero. */
  at: number;
  onTurn: (at: number) => void;
  /** The pieces something was written about, which get a mark in the strip. */
  marked?: ReadonlySet<number>;
  /** What was written about the one on screen. */
  note?: ReactNode;
}) {
  const { environmentId, threadRef, onTurn, marked } = props;
  const gt = useGT();
  const pieces = props.media.flatMap((piece): readonly Piece[] => {
    const kind = forkMediaKind(piece);
    return kind && piece.attachmentId ? [{ kind, attachmentId: piece.attachmentId, piece }] : [];
  });
  const count = pieces.length;
  const at = Math.min(Math.max(props.at, 0), count - 1);
  const piece = pieces[at];
  const video = useRef<HTMLVideoElement | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [seconds] = useState(() => new Map<string, number>());
  const [isOpen, setIsOpen] = useState(false);
  const files = pieces.filter(({ kind }) => kind !== "page");
  const urls = useAssetUrls(environmentId, files.map(fileResource));
  if (!piece) return null;
  const shown = { ...piece, environmentId };
  const isPage = piece.kind === "page";
  const isPair = count === 2 && pieces.every(({ kind }) => kind === "picture");
  const turn = (to: number) => {
    if (to < 0 || to >= count) return;
    onTurn(to);
    strip.current?.children[to]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // In a video the arrows go through the video.
    if (event.target instanceof HTMLVideoElement || event.altKey || event.metaKey || event.ctrlKey)
      return;
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step === undefined || count < 2) return;
    event.preventDefault();
    event.stopPropagation();
    turn(at + step);
  };
  const arrow = (step: -1 | 1) => (
    <Button
      size="icon-sm"
      variant="outline"
      aria-label={
        step < 0
          ? gt({ context: "the one before, in a row of pictures" })`Previous`
          : gt({ context: "the one after, in a row of pictures" })`Next`
      }
      disabled={at + step < 0 || at + step >= count}
      onClick={() => turn(at + step)}
    >
      {step < 0 ? <ChevronLeftIcon /> : <ChevronRightIcon />}
    </Button>
  );
  const label = (one: Piece, index: number) => {
    const name = {
      picture: gt`Picture ${{ number: index + 1 }}`,
      video: gt`Video ${{ number: index + 1 }}`,
      page: gt`Page ${{ number: index + 1 }}`,
    }[one.kind];
    return [name, nameOf(one), marked?.has(index) ? gt`Has a note` : ""].filter(Boolean).join(", ");
  };
  return (
    <div
      role="group"
      aria-label={gt`Pictures, videos and pages`}
      onKeyDown={onKeyDown}
      className="@container/media overflow-hidden rounded-2xl border bg-card shadow-xs"
    >
      {isPair && (
        <Pair
          pieces={pieces.map((one) => ({ ...one, environmentId }))}
          marked={marked}
          note={{ at, text: props.note }}
          onOpen={(index) => {
            onTurn(index);
            setIsOpen(true);
          }}
        />
      )}
      <div className={isPair ? "@2xl/media:hidden" : "contents"}>
        <div
          className={cn(
            "relative flex items-center justify-center overflow-hidden bg-muted/60",
            isPage
              ? "max-h-[70dvh] min-h-48"
              : count > 1
                ? "h-72 @lg/media:h-82"
                : "h-64 @lg/media:h-92",
          )}
        >
          {isPage ? (
            // The arrows stand beside a page, never on its words.
            <div
              className={cn(
                "max-h-[70dvh] w-full overflow-y-auto bg-card",
                count > 1 ? "px-2 @2xl/media:px-12" : "px-2",
              )}
            >
              <HtmlRenderFrame
                key={piece.attachmentId}
                environmentId={environmentId}
                htmlRender={{
                  attachmentId: piece.attachmentId,
                  title: nameOf(piece),
                  height: piece.piece.height ?? 400,
                  ...(piece.piece.heights ? { heights: piece.piece.heights } : {}),
                }}
                threadRef={threadRef}
              />
            </div>
          ) : piece.kind === "video" ? (
            <StageVideo
              key={piece.attachmentId}
              {...shown}
              player={video}
              onElement={(element) => void (video.current = element)}
              seconds={seconds}
            />
          ) : (
            <StagePicture key={piece.attachmentId} {...shown} />
          )}
          {count > 1 && (
            <div className="hidden @2xl/media:contents">
              <span className="absolute start-3 top-1/2 -translate-y-1/2">{arrow(-1)}</span>
              <span className="absolute end-3 top-1/2 -translate-y-1/2">{arrow(1)}</span>
            </div>
          )}
          {/* A page has its own. */}
          {!isPage && (
            <span className="absolute end-3 top-3">
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={gt`Full screen`}
                onClick={() => {
                  // The player itself goes full screen, so there is never a second one.
                  if (piece.kind === "video") void video.current?.requestFullscreen?.();
                  else setIsOpen(true);
                }}
              >
                <MaximizeIcon />
              </Button>
            </span>
          )}
        </div>
        {(nameOf(piece) || props.note) && (
          <div className="flex flex-col gap-1.5 border-t px-4 py-2.5 text-sm">
            {nameOf(piece) && (
              <p dir="auto" className="text-pretty wrap-anywhere text-muted-foreground">
                {nameOf(piece)}
              </p>
            )}
            {props.note}
          </div>
        )}
        {count > 1 && (
          <div className="flex items-center gap-3 border-t">
            <div ref={strip} className="flex min-w-0 flex-1 gap-2 overflow-x-auto p-2.5">
              {pieces.map((one, index) => (
                <button
                  key={one.attachmentId}
                  type="button"
                  aria-label={label(one, index)}
                  aria-current={index === at}
                  onClick={() => turn(index)}
                  className={cn(
                    "relative h-15 w-12 shrink-0 cursor-pointer overflow-hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    index === at
                      ? "ring-2 ring-message-action ring-offset-2 ring-offset-card focus-visible:ring-message-action"
                      : "opacity-80 hover:opacity-100",
                  )}
                >
                  <Small {...one} environmentId={environmentId} />
                  {marked?.has(index) && <NoteMark />}
                </button>
              ))}
            </div>
            {/* A narrow page has no room beside the piece, and they would lie on it. */}
            <span className="flex shrink-0 items-center gap-2 pe-4 text-xs text-muted-foreground tabular-nums">
              <span className="contents @2xl/media:hidden">{arrow(-1)}</span>
              {gt`${{ number: at + 1 }} of ${{ count }}`}
              <span className="contents @2xl/media:hidden">{arrow(1)}</span>
            </span>
          </div>
        )}
      </div>
      {isOpen && (
        <ExpandedImageDialog
          preview={{
            images: files.map((one, index) => ({
              src: urls[index] ?? null,
              name: nameOf(one),
              ...(one.kind === "video" ? { type: "video" as const } : {}),
            })),
            index: files.indexOf(piece),
          }}
          onClose={() => setIsOpen(false)}
        />
      )}
    </div>
  );
}

/** The viewer where nothing is written about a single piece. */
export function InboxMedia(
  props: Pick<Parameters<typeof InboxMediaViewer>[0], "environmentId" | "threadRef"> & {
    media: readonly ForkMediaPiece[] | undefined;
  },
) {
  const { media, ...place } = props;
  const [at, setAt] = useState(0);
  return media?.length ? (
    <InboxMediaViewer {...place} media={media} at={at} onTurn={setAt} />
  ) : null;
}

/**
 * The same pieces as small tiles that open large, where the answers below have to stay in sight. A
 * page is read where it stands, so with one of those the viewer stays.
 */
export function InboxMediaTiles(props: Parameters<typeof InboxMedia>[0]) {
  const { media = [], environmentId } = props;
  const gt = useGT();
  const [open, setOpen] = useState<number | null>(null);
  const pieces = media.flatMap((piece): readonly Piece[] => {
    const kind = forkMediaKind(piece);
    return kind && piece.attachmentId ? [{ kind, attachmentId: piece.attachmentId, piece }] : [];
  });
  const isRead = pieces.some(({ kind }) => kind === "page");
  const urls = useAssetUrls(environmentId, isRead ? [] : pieces.map(fileResource));
  if (isRead) return <InboxMedia {...props} />;
  if (pieces.length === 0) return null;
  return (
    <div role="group" aria-label={gt`Pictures, videos and pages`} className="flex flex-wrap gap-2">
      {pieces.map((one, index) => (
        <button
          key={one.attachmentId}
          type="button"
          aria-label={[
            one.kind === "video"
              ? gt`Video ${{ number: index + 1 }}`
              : gt`Picture ${{ number: index + 1 }}`,
            nameOf(one),
          ]
            .filter(Boolean)
            .join(", ")}
          onClick={() => setOpen(index)}
          className="relative h-14 w-24 shrink-0 cursor-pointer overflow-hidden rounded-xl border bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @sm/composer-surface:h-21 @sm/composer-surface:w-36"
        >
          <Small {...one} environmentId={environmentId} />
        </button>
      ))}
      {open !== null && (
        <ExpandedImageDialog
          preview={{
            images: pieces.map((one, index) => ({
              src: urls[index] ?? null,
              name: nameOf(one),
              ...(one.kind === "video" ? { type: "video" as const } : {}),
            })),
            index: open,
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
