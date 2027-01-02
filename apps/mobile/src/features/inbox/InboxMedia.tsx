import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  forkMediaKind,
  type ForkMediaKind,
  type ForkMediaPiece,
} from "@t3tools/contracts/forkMedia";
import { formatBytes } from "@t3tools/shared/formatBytes";
import type { VideoPlayer } from "expo-video";
import { Image } from "expo-image";
import { useGT } from "gt-react-native";
import { type ReactNode, useRef, useState } from "react";
import { Pressable, ScrollView, type ScrollViewInstance, View } from "react-native";

import { MediaVideoPlayer } from "../../components/MediaVideoPlayer";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { FilePreviewModal, type FilePreviewSource } from "../../components/ui/FilePreviewModal";
import type { FilePreviewItem } from "../../components/ui/FilePreviewModal.types";
import { PresentationSource } from "../../components/ui/NativePresentation";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { VideoThumbnailImage } from "../../components/VideoThumbnailImage";
import { cn } from "../../lib/cn";
import { filePreviewSourceIdentifier } from "../../lib/filePreviewGallery";
import { mediaVideoThumbnailKey } from "../../lib/videoPreviewSource";
import { useImageAssetUrlState, useRefreshAssetUrl } from "../../state/assets";
import { ThreadHtmlRender } from "../threads/HtmlRenderWebView";
import { inboxStageHeight } from "./inboxStageHeight";
import { useInboxStage } from "./useInboxStage";

const SMALL = { width: 48, height: 60 };
/** From one small piece to the next, with the gap between them. */
const SMALL_STEP = SMALL.width + 8;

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
const previewOf = (shown: Shown): FilePreviewItem => ({
  kind: "image",
  name: nameOf(shown),
  ...(shown.piece.alt ? { forkTitle: shown.piece.alt } : {}),
  environmentId: shown.environmentId,
  resource: fileResource(shown),
});
const thumbnailKeyOf = (shown: Shown) =>
  mediaVideoThumbnailKey({
    type: "media",
    name: nameOf(shown),
    mimeType: shown.piece.mimeType ?? "",
    environmentId: shown.environmentId,
    resource: fileResource(shown),
  });

function Failed(props: { readonly text: string; readonly onRetry: () => void }) {
  const gt = useGT();
  return (
    <View className="items-center gap-2 px-4">
      <AppText textRole="footnote" className="text-center text-foreground-muted">
        {props.text}
      </AppText>
      <Pressable
        accessibilityRole="button"
        className="min-h-[44px] justify-center px-4 active:opacity-60"
        onPress={props.onRetry}
      >
        <AppText textRole="body" className="font-t3-medium">
          {gt({ context: "verb, loads the file again" })`Retry`}
        </AppText>
      </Pressable>
    </View>
  );
}

/** `onOpen` shows it full screen, from where every other picture is a swipe away. */
function StagePicture(props: Shown & { readonly onOpen: () => void }) {
  const gt = useGT();
  const asset = useImageAssetUrlState(props.environmentId, fileResource(props));
  const refresh = useRefreshAssetUrl(props.environmentId, fileResource(props));
  const [isBroken, setIsBroken] = useState(false);
  if (isBroken || asset._tag === "Failure")
    return (
      <Failed
        text={gt`This picture could not be loaded.`}
        onRetry={() => void refresh().then((url) => url !== null && setIsBroken(false))}
      />
    );
  return (
    // It has no size of its own, and a picture as large as nothing is not drawn.
    <PresentationSource
      identifier={filePreviewSourceIdentifier(previewOf(props))}
      style={{ width: "100%", height: "100%" }}
    >
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel={nameOf(props) || gt`Picture`}
        accessibilityHint={gt`Opens the picture full screen`}
        className="h-full w-full"
        onPress={props.onOpen}
      >
        {asset._tag === "Success" ? (
          <Image
            source={{ uri: asset.url }}
            contentFit="contain"
            cachePolicy="memory-disk"
            accessible={false}
            style={{ width: "100%", height: "100%" }}
            onError={() => setIsBroken(true)}
          />
        ) : null}
      </Pressable>
    </PresentationSource>
  );
}

/**
 * Keeps how far a video got, and goes on from there once it is ready again: after Retry on a link
 * that ran out, or when the user comes back to it from another piece.
 */
function keepPlace(attachmentId: string, seconds: Map<string, number>) {
  let listening: { readonly remove: () => void }[] = [];
  return (player: VideoPlayer | null) => {
    for (const one of listening) one.remove();
    listening = [];
    if (!player) return;
    const from = seconds.get(attachmentId) ?? 0;
    if (Math.abs(player.currentTime - from) > 1) player.currentTime = from;
    player.timeUpdateEventInterval = 1;
    listening = [
      player.addListener("timeUpdate", ({ currentTime }) => {
        if (currentTime > 0) seconds.set(attachmentId, currentTime);
      }),
      player.addListener("playToEnd", () => seconds.delete(attachmentId)),
    ];
  };
}

/** The one player. Nothing but a still picture loads before the user asks for the video. */
function StageVideo(props: Shown & { readonly seconds: Map<string, number> }) {
  const { environmentId, piece, attachmentId, seconds } = props;
  const gt = useGT();
  const resource = fileResource(props);
  // What is on screen stays there while the connection is away. Play asks for a link of its own.
  const asset = useImageAssetUrlState(environmentId, resource);
  const refresh = useRefreshAssetUrl(environmentId, resource);
  const [isStarted, setIsStarted] = useState(false);
  const [playerRef] = useState(() => keepPlace(attachmentId, seconds));
  const uri = asset._tag === "Success" ? asset.url : null;
  const key = thumbnailKeyOf(props);
  if (!isStarted && asset._tag === "Failure")
    return <Failed text={gt`This video could not be loaded.`} onRetry={() => void refresh()} />;
  if (isStarted)
    return (
      <View className="h-full w-full bg-black">
        <MediaVideoPlayer
          expanded
          autoPlay
          playerRef={playerRef}
          uri={uri}
          resolvePlaybackUri={refresh}
          name={nameOf(props)}
          thumbnailKey={key}
          borderRadius={0}
        />
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={gt`Play ${{ name: nameOf(props) }}`}
      accessibilityValue={piece.bytes === undefined ? {} : { text: formatBytes(piece.bytes) }}
      disabled={uri === null}
      className="h-full w-full items-center justify-center"
      onPress={() => setIsStarted(true)}
    >
      <VideoThumbnailImage cacheKey={key} source={uri} contentFit="contain" />
      <View className="size-14 items-center justify-center rounded-full bg-black/55">
        <SymbolView name="play.fill" size={24} tintColor="#ffffff" type="monochrome" />
      </View>
      {piece.bytes === undefined ? null : (
        <View className="absolute bottom-3 left-3 rounded-md bg-black/65 px-2 py-1">
          <AppText textRole="caption" className="tabular-nums text-white">
            {formatBytes(piece.bytes)}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

function StagePage(props: Shown & { readonly threadRef: ScopedThreadRef; readonly width: number }) {
  const { piece, threadRef, attachmentId } = props;
  const { colors } = useControlTheme();
  return (
    <ThreadHtmlRender
      forkPage
      citeItemId={undefined}
      environmentId={props.environmentId}
      threadId={threadRef.threadId}
      render={{
        attachmentId,
        title: nameOf(props),
        height: piece.height ?? 400,
        ...(piece.heights ? { heights: piece.heights } : {}),
      }}
      frameWidth={props.width}
      iconColor={colors["--color-icon-subtle"]}
    />
  );
}

function SmallPicture(props: Shown) {
  const asset = useImageAssetUrlState(props.environmentId, fileResource(props));
  return asset._tag === "Success" ? (
    <Image
      source={{ uri: asset.url }}
      contentFit="cover"
      cachePolicy="memory-disk"
      accessible={false}
      style={{ width: "100%", height: "100%" }}
    />
  ) : null;
}

/** Its first picture. No player runs for it. */
function SmallVideo(props: Shown) {
  const asset = useImageAssetUrlState(props.environmentId, fileResource(props));
  return (
    <>
      <VideoThumbnailImage
        cacheKey={thumbnailKeyOf(props)}
        source={asset._tag === "Success" ? asset.url : null}
      />
      <SymbolView name="play.fill" size={16} tintColor="#ffffff" type="monochrome" />
    </>
  );
}

/**
 * Pictures, videos and pages in the order they were sent: one of them large, the rest in a strip.
 * Whoever shows it knows which one is on screen, so that words about it can go with that one.
 */
export function InboxMediaViewer(props: {
  readonly media: readonly ForkMediaPiece[];
  readonly threadRef: ScopedThreadRef;
  readonly className?: string;
  /** The piece on screen, from zero. */
  readonly at: number;
  readonly onTurn: (at: number) => void;
  /** The pieces something was written about, which get a mark in the strip. */
  readonly marked?: ReadonlySet<number>;
  /** What was written about the one on screen. */
  readonly note?: ReactNode;
  /** All of it is to be in sight above the answers on the page's reply box. */
  readonly staysClear?: boolean | undefined;
}) {
  const { threadRef, marked } = props;
  const { environmentId } = threadRef;
  const gt = useGT();
  const pieces = props.media.flatMap((piece): readonly Shown[] => {
    const kind = forkMediaKind(piece);
    return kind && piece.attachmentId
      ? [{ kind, attachmentId: piece.attachmentId, piece, environmentId }]
      : [];
  });
  const count = pieces.length;
  const at = Math.min(Math.max(props.at, 0), count - 1);
  const piece = pieces[at];
  const strip = useRef<ScrollViewInstance>(null);
  const [seconds] = useState(() => new Map<string, number>());
  const [width, setWidth] = useState(0);
  const [opened, setOpened] = useState<FilePreviewSource | null>(null);
  const { left, isHidden, onViewer, onStage } = useInboxStage(props.staysClear === true);
  if (!piece) return null;
  const turn = (to: number) => {
    props.onTurn(to);
    // The one before it stays in sight, to show that there is more that way.
    strip.current?.scrollTo({ x: Math.max(0, (to - 1) * SMALL_STEP), animated: true });
  };
  const open = () =>
    setOpened({
      ...previewOf(piece),
      gallery: pieces.filter(({ kind }) => kind === "picture").map(previewOf),
    });
  const label = (one: Piece, index: number) => {
    const name = {
      picture: gt`Picture ${{ number: index + 1 }}`,
      video: gt`Video ${{ number: index + 1 }}`,
      page: gt`Page ${{ number: index + 1 }}`,
    }[one.kind];
    return [name, nameOf(one), marked?.has(index) ? gt`Has a note` : ""].filter(Boolean).join(", ");
  };
  return (
    <View
      className={cn("overflow-hidden rounded-[20px] border border-border bg-card", props.className)}
      style={{ opacity: isHidden ? 0 : 1 }}
      onLayout={(event) => {
        setWidth(event.nativeEvent.layout.width - 2);
        onViewer(event);
      }}
    >
      <View onLayout={onStage}>
        {piece.kind === "page" ? (
          width > 0 ? (
            <StagePage key={piece.attachmentId} {...piece} threadRef={threadRef} width={width} />
          ) : null
        ) : (
          <View
            className="items-center justify-center bg-subtle"
            style={{ height: inboxStageHeight(left) }}
          >
            {piece.kind === "video" ? (
              <StageVideo key={piece.attachmentId} {...piece} seconds={seconds} />
            ) : (
              <>
                <StagePicture key={piece.attachmentId} {...piece} onOpen={open} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={gt`Full screen`}
                  hitSlop={8}
                  className="absolute right-3 top-3 size-9 items-center justify-center rounded-[10px] border border-border bg-card active:opacity-60"
                  onPress={open}
                >
                  <SymbolView
                    name="arrow.up.left.and.arrow.down.right"
                    size={15}
                    tintColorClassName="accent-foreground"
                  />
                </Pressable>
              </>
            )}
          </View>
        )}
      </View>
      {nameOf(piece) || props.note || count > 1 ? (
        <View className="gap-1.5 border-t border-border px-4 py-2.5">
          <View className="flex-row items-start gap-3">
            <AppText textRole="footnote" className="min-w-0 flex-1 text-foreground-muted">
              {nameOf(piece)}
            </AppText>
            {count > 1 ? (
              <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
                {gt`${{ number: at + 1 }} of ${{ count }}`}
              </AppText>
            ) : null}
          </View>
          {props.note}
        </View>
      ) : null}
      {count > 1 ? (
        <ScrollView
          ref={strip}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          className="border-t border-border"
          contentContainerStyle={{ gap: SMALL_STEP - SMALL.width, padding: 10 }}
        >
          {pieces.map((one, index) => (
            <Pressable
              key={one.attachmentId}
              accessibilityRole="button"
              accessibilityLabel={label(one, index)}
              accessibilityState={{ selected: index === at }}
              // The ring stands around the picture, with a little air between them.
              className={cn(
                "-m-1 rounded-[11px] border-2 p-0.5 active:opacity-70",
                index === at ? "border-primary" : "border-transparent opacity-80",
              )}
              onPress={() => turn(index)}
            >
              <View
                className="items-center justify-center overflow-hidden rounded-[7px] bg-subtle"
                style={SMALL}
              >
                {one.kind === "picture" ? (
                  <SmallPicture {...one} />
                ) : one.kind === "video" ? (
                  <SmallVideo {...one} />
                ) : (
                  <SymbolView
                    name="doc.text"
                    size={20}
                    tintColorClassName="accent-foreground-muted"
                  />
                )}
                {marked?.has(index) ? (
                  <View className="absolute right-0.5 top-0.5 size-[18px] items-center justify-center rounded-full bg-card">
                    <SymbolView
                      name="text.bubble"
                      size={11}
                      weight="semibold"
                      tintColorClassName="accent-primary"
                    />
                  </View>
                ) : null}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <FilePreviewModal source={opened} onRequestClose={() => setOpened(null)} />
    </View>
  );
}

/** The viewer where nothing is written about a single piece. */
export function InboxMedia(props: {
  readonly media: readonly ForkMediaPiece[] | undefined;
  readonly threadRef: ScopedThreadRef;
  readonly className?: string;
  readonly staysClear?: boolean | undefined;
}) {
  const { media, ...place } = props;
  const [at, setAt] = useState(0);
  return media?.length ? (
    <InboxMediaViewer {...place} media={media} at={at} onTurn={setAt} />
  ) : null;
}
