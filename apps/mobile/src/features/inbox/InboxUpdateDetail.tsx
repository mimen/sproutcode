import type { AssetResource } from "@t3tools/contracts/assets";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ForkUpdateDetail } from "@t3tools/contracts/forkUpdates";
import { Image } from "expo-image";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { MediaVideoPlayer } from "../../components/MediaVideoPlayer";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { FilePreviewModal, type FilePreviewSource } from "../../components/ui/FilePreviewModal";
import type { FilePreviewItem } from "../../components/ui/FilePreviewModal.types";
import { PresentationSource } from "../../components/ui/NativePresentation";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";
import { filePreviewSourceIdentifier } from "../../lib/filePreviewGallery";
import { mediaVideoThumbnailKey, type MediaVideoPreviewSource } from "../../lib/videoPreviewSource";
import { cachedVideoThumbnail, loadVideoThumbnail } from "../../lib/videoThumbnails";
import { useAssetUrlState, useImageAssetUrlState, useRefreshAssetUrl } from "../../state/assets";
import { ThreadHtmlRender } from "../threads/HtmlRenderWebView";
import { ThreadInlineFilePreview } from "../threads/ThreadInlineFilePreview";
import { InboxServiceMark } from "./InboxServiceMark";

const CARD = "overflow-hidden rounded-[20px] border border-border bg-card";
/** What a page keeps clear at each side of its own accord. */
const PAGE_GUTTER = 8;

interface FileProps {
  readonly detail: ForkUpdateDetail;
  readonly environmentId: EnvironmentId;
  readonly resource: Extract<AssetResource, { readonly _tag: "attachment" }>;
  readonly name: string;
  readonly width: number;
}

const fileResource = ({ name, mimeType }: ForkUpdateDetail, attachmentId: string) => ({
  _tag: "attachment" as const,
  attachmentId,
  ...(name ? { fileName: name } : {}),
  ...(mimeType ? { mimeType } : {}),
  disposition: "inline" as const,
});

/** Where the file is gone, its description still says what it was. */
function Missing({ name }: { readonly name: string }) {
  const gt = useGT();
  return (
    <View className={cn(CARD, "flex-row items-center gap-3 px-4 py-3")}>
      <SymbolView name="doc.text" size={18} tintColorClassName="accent-foreground-muted" />
      <View className="min-w-0 flex-1">
        {name ? <AppText textRole="body">{name}</AppText> : null}
        <AppText textRole="footnote" className="text-foreground-muted">
          {gt`This file could not be loaded.`}
        </AppText>
      </View>
    </View>
  );
}

/** `gallery` is there when it is one of a set, to swipe through from any of them. */
function Picture(props: FileProps & { readonly gallery?: readonly FilePreviewItem[] }) {
  const { environmentId, resource, name, width, gallery } = props;
  const gt = useGT();
  const tallest = useWindowDimensions().height * 0.6;
  const asset = useImageAssetUrlState(environmentId, resource);
  const [aspect, setAspect] = useState(3 / 2);
  const [broken, setBroken] = useState(false);
  const [opened, setOpened] = useState<FilePreviewSource | null>(null);
  if (broken || asset._tag === "Failure") return <Missing name={name} />;
  const item: FilePreviewItem = { kind: "image", name, environmentId, resource };
  const height = Math.min(width / aspect, tallest);
  return (
    <>
      <PresentationSource identifier={filePreviewSourceIdentifier(item)}>
        <Pressable
          accessibilityRole="imagebutton"
          accessibilityLabel={name || gt`Picture`}
          accessibilityHint={gt`Opens the picture full screen`}
          className="self-start overflow-hidden rounded-2xl bg-subtle"
          style={{ width: Math.min(width, height * aspect), height }}
          onPress={() => setOpened(gallery ? { ...item, gallery } : item)}
        >
          {asset._tag === "Success" ? (
            <Image
              source={{ uri: asset.url }}
              contentFit="cover"
              cachePolicy="memory-disk"
              accessible={false}
              style={{ width: "100%", height: "100%" }}
              onLoad={({ source }) => {
                if (source.width > 0 && source.height > 0) setAspect(source.width / source.height);
              }}
              onError={() => setBroken(true)}
            />
          ) : null}
        </Pressable>
      </PresentationSource>
      <FilePreviewModal source={opened} onRequestClose={() => setOpened(null)} />
    </>
  );
}

/** As wide as a picture, with the phone's own controls. */
function Video({ detail, environmentId, resource, name, width }: FileProps) {
  const tallest = useWindowDimensions().height * 0.6;
  const source: MediaVideoPreviewSource = {
    type: "media",
    name,
    mimeType: detail.mimeType ?? "",
    environmentId,
    resource,
  };
  const key = mediaVideoThumbnailKey(source);
  const asset = useAssetUrlState(environmentId, resource);
  const refresh = useRefreshAssetUrl(environmentId, resource);
  const uri = asset._tag === "Success" ? asset.url : null;
  const [aspect, setAspect] = useState(() => {
    const known = cachedVideoThumbnail(key);
    return known ? known.width / known.height : null;
  });
  const sizeFrom = aspect === null ? uri : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a frame of the video is the one thing that says its shape before it plays
  useEffect(() => {
    if (sizeFrom === null) return;
    const controller = new AbortController();
    void loadVideoThumbnail(
      key,
      async () => ({ uri: sizeFrom, dispose: () => undefined }),
      controller.signal,
    ).then((frame) => {
      if (frame && !controller.signal.aborted) setAspect(frame.width / frame.height);
    });
    return () => controller.abort();
  }, [key, sizeFrom]);
  if (asset._tag === "Failure") return <Missing name={name} />;
  return (
    <View
      className="overflow-hidden rounded-2xl bg-black"
      style={{ width, height: Math.min(width / (aspect ?? 16 / 9), tallest) }}
    >
      <MediaVideoPlayer
        expanded
        uri={uri}
        resolvePlaybackUri={refresh}
        name={name}
        thumbnailKey={key}
        borderRadius={0}
      />
    </View>
  );
}

/** A file the phone's own viewer shows, such as a PDF. */
function Document({ environmentId, resource, name, detail }: FileProps) {
  const gt = useGT();
  const [opened, setOpened] = useState<FilePreviewSource | null>(null);
  const { mimeType } = detail;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={gt`Open ${{ name }}`}
        className={cn(CARD, "min-h-[56px] flex-row items-center gap-3 px-4 py-3 active:opacity-70")}
        onPress={() =>
          setOpened({
            kind: mimeType === "application/pdf" ? "pdf" : "document",
            name: detail.name ?? name,
            ...(mimeType ? { mimeType } : {}),
            environmentId,
            resource,
          })
        }
      >
        <SymbolView name="doc.text" size={20} tintColorClassName="accent-foreground-muted" />
        <AppText textRole="body" numberOfLines={2} className="min-w-0 flex-1">
          {name}
        </AppText>
        <SymbolView
          name="chevron.right"
          size={12}
          weight="semibold"
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
      <FilePreviewModal source={opened} onRequestClose={() => setOpened(null)} />
    </>
  );
}

function Payment({ detail }: { readonly detail: ForkUpdateDetail }) {
  const { service, amount, status, lines = [] } = detail;
  // Text this large leaves no room beside a label.
  const stacked = useWindowDimensions().fontScale >= 1.5;
  return (
    <View className={CARD}>
      <View className="gap-1.5 px-[18px] py-4">
        {service ? (
          <View className="flex-row items-center gap-2">
            <InboxServiceMark service={service} />
            <AppText textRole="body" className="shrink">
              {service}
            </AppText>
          </View>
        ) : null}
        <AppText textRole="display" className="tabular-nums">
          {amount}
        </AppText>
        {status ? (
          <AppText textRole="body" className="text-foreground-muted">
            {status}
          </AppText>
        ) : null}
      </View>
      {lines.length > 0 ? (
        <View className="border-t border-border px-[18px] py-2.5">
          {lines.map(({ label, value }, index) => (
            <View
              // oxlint-disable-next-line react/no-array-index-key -- lines never change, and two can read the same
              key={index}
              accessible
              className={cn("py-1.5", !stacked && "flex-row justify-between gap-4")}
            >
              <AppText textRole="body" className="shrink text-foreground-muted">
                {label}
              </AppText>
              <AppText
                textRole="body"
                className={cn("shrink tabular-nums", !stacked && "text-right")}
              >
                {value}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** From here two pictures beside each other are each as wide as a phone shows one. */
const TWO_ACROSS = 640;
const MEDIA_GAP = 16;

/** Pictures and videos in the order they were sent. Its words tell one from the next. */
export function InboxUpdateMedia(props: {
  readonly media: readonly ForkUpdateDetail[];
  readonly environmentId: EnvironmentId;
  /** How wide the page is, without its sides. */
  readonly width: number;
}) {
  const { environmentId, media } = props;
  const width =
    media.length > 1 && props.width >= TWO_ACROSS ? (props.width - MEDIA_GAP) / 2 : props.width;
  const files = media.flatMap((detail) =>
    detail.attachmentId
      ? [
          {
            detail,
            environmentId,
            resource: fileResource(detail, detail.attachmentId),
            name: detail.alt ?? detail.name ?? "",
            width,
          },
        ]
      : [],
  );
  const isVideo = ({ detail }: FileProps) => detail.mimeType?.startsWith("video/") === true;
  const gallery = files
    .filter((file) => !isVideo(file))
    .map(({ name, resource }) => ({ kind: "image" as const, name, environmentId, resource }));
  return (
    <View className="flex-row flex-wrap" style={{ columnGap: MEDIA_GAP, rowGap: 20 }}>
      {files.map((file) => (
        <View key={file.resource.attachmentId} className="gap-2" style={{ width }}>
          {isVideo(file) ? <Video {...file} /> : <Picture {...file} gallery={gallery} />}
          {file.detail.alt ? (
            <AppText
              textRole="footnote"
              className="text-foreground-muted"
              // The picture is already called this.
              accessibilityElementsHidden
              importantForAccessibility="no"
            >
              {file.detail.alt}
            </AppText>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/** The thing an update is about. A kind this app does not know is left out. */
export function InboxUpdateDetail(props: {
  readonly detail: ForkUpdateDetail;
  readonly threadRef: ScopedThreadRef;
  /** How wide the page is, without its sides. */
  readonly width: number;
}) {
  const { detail, threadRef, width } = props;
  const { environmentId, threadId } = threadRef;
  const { colors } = useControlTheme();
  const gt = useGT();
  const { attachmentId, mimeType = "" } = detail;
  if (detail.type === "payment") return detail.amount ? <Payment detail={detail} /> : null;
  if (!attachmentId) return null;
  if (detail.type === "page")
    return (
      <View style={{ marginHorizontal: -PAGE_GUTTER }}>
        <ThreadHtmlRender
          forkPage
          citeItemId={undefined}
          environmentId={environmentId}
          threadId={threadId}
          render={{
            attachmentId,
            title: detail.name ?? "",
            height: detail.height ?? 400,
            ...(detail.heights ? { heights: detail.heights } : {}),
          }}
          frameWidth={width}
          iconColor={colors["--color-icon-subtle"]}
        />
      </View>
    );
  if (detail.type !== "file") return null;
  const resource = fileResource(detail, attachmentId);
  const name = detail.alt ?? detail.name ?? "";
  const file = { detail, environmentId, resource, name, width };
  if (mimeType.startsWith("image/")) return <Picture {...file} />;
  if (mimeType.startsWith("video/")) return <Video {...file} />;
  if (mimeType.startsWith("audio/"))
    return (
      <View className={CARD}>
        <ThreadInlineFilePreview
          draft
          source={{
            kind: "document",
            name: name || gt`Audio`,
            mimeType,
            environmentId,
            resource,
          }}
        />
      </View>
    );
  return <Document {...file} name={name || gt`File`} />;
}
