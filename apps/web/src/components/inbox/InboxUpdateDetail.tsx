import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkUpdateDetail } from "@t3tools/contracts/forkUpdates";
import { useGT } from "gt-react";
import { FileTextIcon, Maximize2Icon } from "lucide-react";
import { lazy, type ReactNode, Suspense, useState } from "react";

import { useAssetUrls, useAssetUrlState } from "../../assets/assetUrls";
import { cn } from "../../lib/utils";
import { ExpandedImageDialog } from "../chat/ExpandedImageDialog";
import { HtmlRenderFrame } from "../chat/HtmlRenderFrame";
import { AudioPreview } from "../files/AudioPreview";
import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { inboxServiceIcon } from "./InboxServiceIcon";

const BrowserDocumentFrame = lazy(() =>
  import("../files/BrowserDocumentFrame").then((module) => ({
    default: module.BrowserDocumentFrame,
  })),
);

interface Shown {
  readonly detail: ForkUpdateDetail;
  readonly environmentId: EnvironmentId;
}
type FileProps = Shown & { readonly attachmentId: string };

const fileResource = (detail: ForkUpdateDetail, attachmentId: string) => ({
  _tag: "attachment" as const,
  attachmentId,
  ...(detail.name ? { fileName: detail.name } : {}),
  ...(detail.mimeType ? { mimeType: detail.mimeType } : {}),
  disposition: "inline" as const,
});

function useFile({ detail, environmentId, attachmentId }: FileProps) {
  const state = useAssetUrlState(environmentId, fileResource(detail, attachmentId));
  return {
    src: state._tag === "Success" ? state.url : null,
    failed: state._tag === "Failure",
    name: detail.alt ?? detail.name ?? "",
  };
}

/** Where the file is gone, its description still says what it was. */
function Missing({ name }: { name: string }) {
  const gt = useGT();
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm">
      <FileTextIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span dir="auto" className="block wrap-anywhere">
          {name}
        </span>
        <span className="block text-xs text-muted-foreground">{gt`This file could not be loaded.`}</span>
      </span>
    </div>
  );
}

/** `onOpen` is there when it is one of a set, which opens as a whole. */
function Picture(props: FileProps & { onOpen?: () => void }) {
  const gt = useGT();
  const { src, failed, name } = useFile(props);
  const [broken, setBroken] = useState(false);
  const [open, setOpen] = useState(false);
  if (failed || broken) return <Missing name={name} />;
  if (!src) return <Skeleton className="h-72 w-full" />;
  return (
    <figure className="relative w-fit max-w-full overflow-hidden rounded-xl outline -outline-offset-1 outline-border">
      <img
        src={src}
        alt={name}
        onError={() => setBroken(true)}
        className="max-h-[60dvh] max-w-full object-contain"
      />
      <span className="absolute end-3 bottom-3">
        <Button
          variant="media-close"
          size="icon"
          aria-label={gt`Open the picture`}
          onClick={props.onOpen ?? (() => setOpen(true))}
        >
          <Maximize2Icon />
        </Button>
      </span>
      {open && (
        <ExpandedImageDialog
          preview={{ images: [{ src, name }], index: 0 }}
          onClose={() => setOpen(false)}
        />
      )}
    </figure>
  );
}

function Pdf(props: FileProps) {
  const { src, failed, name } = useFile(props);
  if (failed) return <Missing name={name} />;
  return (
    <div className="flex h-[70dvh] flex-col overflow-hidden rounded-xl border">
      {src && (
        <Suspense fallback={null}>
          <BrowserDocumentFrame pdf src={src} title={name} documentKey={props.attachmentId} />
        </Suspense>
      )}
    </div>
  );
}

function Sound(props: FileProps) {
  const { src, failed, name } = useFile(props);
  const [broken, setBroken] = useState(false);
  if (failed || broken) return <Missing name={name} />;
  if (!src) return <Skeleton className="h-14 w-full" />;
  return (
    <div className="rounded-xl border bg-card">
      <p dir="auto" className="px-4 pt-3 text-sm wrap-anywhere">
        {name}
      </p>
      <AudioPreview src={src} name={name} onError={() => setBroken(true)} />
    </div>
  );
}

/** A tall video stands beside the text where there is room, any other one is under it. */
function Video(props: FileProps & { children: ReactNode }) {
  const { src, failed, name } = useFile(props);
  const [tall, setTall] = useState(false);
  return (
    <div className="@container/video">
      <div className={cn("flex flex-col gap-4", tall && "@lg/video:flex-row @lg/video:gap-8")}>
        <div className="min-w-0 flex-1 empty:hidden">{props.children}</div>
        <div className={cn("min-w-0", tall && "w-56 shrink-0")}>
          <MediaVideoPlayer
            src={src}
            sourceFailed={failed}
            label={name}
            className="overflow-hidden rounded-xl"
            videoClassName={cn("max-h-[60dvh] w-full", tall && "aspect-9/16")}
            onNaturalDimensions={({ width, height }) => setTall(height > width)}
          />
        </div>
      </div>
    </div>
  );
}

function Payment({ detail }: { detail: ForkUpdateDetail }) {
  const { service, amount, status, lines = [] } = detail;
  return (
    <article className="@container/payment rounded-xl border bg-card text-sm tabular-nums shadow-xs">
      <div className="flex flex-col @lg/payment:flex-row">
        <div
          className={cn(
            "flex shrink-0 flex-col gap-4 p-5",
            lines.length > 0 &&
              "border-b @lg/payment:w-64 @lg/payment:border-e @lg/payment:border-b-0",
          )}
        >
          {service && (
            <span className="flex items-center gap-2 font-medium">
              {inboxServiceIcon(service)}
              <span dir="auto" className="min-w-0 wrap-anywhere">
                {service}
              </span>
            </span>
          )}
          <p className="text-3xl leading-none font-medium tracking-tight wrap-anywhere">{amount}</p>
          {status && (
            <span dir="auto" className="mt-auto text-muted-foreground wrap-anywhere">
              {status}
            </span>
          )}
        </div>
        {lines.length > 0 && (
          <dl className="min-w-0 flex-1 px-5 py-3.5">
            {lines.map(({ label, value }, index) => (
              // oxlint-disable-next-line react/no-array-index-key -- lines never change, and two can read the same
              <div key={index} className="flex justify-between gap-4 py-1.5">
                <dt dir="auto" className="text-muted-foreground wrap-anywhere">
                  {label}
                </dt>
                <dd dir="auto" className="text-end wrap-anywhere">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </article>
  );
}

/** Pictures and videos in the order they were sent. Its words tell one from the next. */
export function InboxUpdateMedia(props: {
  media: readonly ForkUpdateDetail[];
  environmentId: EnvironmentId;
}) {
  const { environmentId } = props;
  const files = props.media.flatMap((detail) =>
    detail.attachmentId ? [{ detail, environmentId, attachmentId: detail.attachmentId }] : [],
  );
  const pictures = files.filter(({ detail }) => detail.mimeType?.startsWith("image/"));
  const urls = useAssetUrls(
    environmentId,
    pictures.map(({ detail, attachmentId }) => fileResource(detail, attachmentId)),
  );
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="@container/media">
      <ul
        className={cn(
          "grid items-start gap-x-4 gap-y-6",
          files.length > 1 && "@2xl/media:grid-cols-2",
        )}
      >
        {files.map((file) => (
          <li key={file.attachmentId} className="flex min-w-0 flex-col gap-2">
            {file.detail.mimeType?.startsWith("video/") ? (
              <Video {...file}>{null}</Video>
            ) : (
              <Picture {...file} onOpen={() => setOpen(pictures.indexOf(file))} />
            )}
            {file.detail.alt && (
              <p
                aria-hidden
                dir="auto"
                className="text-sm text-pretty wrap-anywhere text-muted-foreground"
              >
                {file.detail.alt}
              </p>
            )}
          </li>
        ))}
      </ul>
      {open !== null && (
        <ExpandedImageDialog
          preview={{
            images: pictures.map(({ detail }, index) => ({
              src: urls[index] ?? null,
              name: detail.alt ?? detail.name ?? "",
            })),
            index: open,
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** The text of an update and the thing it is about. A kind this app does not know is left out. */
export function InboxUpdateDetail(props: {
  detail: ForkUpdateDetail | undefined;
  environmentId: EnvironmentId;
  threadRef: ScopedThreadRef;
  children: ReactNode;
}) {
  const { detail, environmentId, children } = props;
  if (!detail) return children;
  if (detail.type === "payment" && detail.amount)
    return (
      <>
        {children}
        <Payment detail={detail} />
      </>
    );
  const { attachmentId, mimeType = "" } = detail;
  if (!attachmentId) return children;
  if (detail.type === "page")
    return (
      <>
        {children}
        {/* The page keeps 8px of its own at each side. */}
        <div className="-mx-2">
          <HtmlRenderFrame
            environmentId={environmentId}
            htmlRender={{
              attachmentId,
              title: detail.name ?? "",
              height: detail.height ?? 400,
              ...(detail.heights ? { heights: detail.heights } : {}),
            }}
            threadRef={props.threadRef}
          />
        </div>
      </>
    );
  if (detail.type !== "file") return children;
  const file = { detail, environmentId, attachmentId };
  if (mimeType.startsWith("video/")) return <Video {...file}>{children}</Video>;
  return (
    <>
      {children}
      {mimeType.startsWith("image/") ? (
        <Picture {...file} />
      ) : mimeType.startsWith("audio/") ? (
        <Sound {...file} />
      ) : mimeType === "application/pdf" ? (
        <Pdf {...file} />
      ) : null}
    </>
  );
}
