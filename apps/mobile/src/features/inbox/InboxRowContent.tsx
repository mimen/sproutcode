import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  type ForkInboxRowIcon,
  type ForkInboxRowView,
  forkInboxRowView,
} from "@t3tools/client-runtime/state/fork-inbox-row";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { Image } from "expo-image";
import { useLocale, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { useImageAssetUrlState } from "../../state/assets";
import { useInboxTime } from "./InboxFacts";
import { PaymentIcon } from "./InboxServiceMark";

const ICONS: Record<ForkInboxRowIcon, AppSymbolName> = {
  passed: "checkmark",
  failed: "exclamationmark.triangle",
  running: "circle.dashed",
  pictures: "photo",
  video: "play.fill",
};

function Note({ note }: { readonly note: NonNullable<ForkInboxRowView["tail"]> }) {
  return (
    <View className="shrink-0 flex-row items-center gap-1">
      {note.icon ? (
        <SymbolView
          name={ICONS[note.icon]}
          size={12}
          weight="medium"
          tintColorClassName={
            note.icon === "passed" ? "accent-adaptive-emerald-600-400" : "accent-foreground-muted"
          }
        />
      ) : null}
      <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
        {note.text}
      </AppText>
    </View>
  );
}

/** The first picture of a request, kept on the phone once it was loaded. */
function Preview(props: {
  readonly environmentId: EnvironmentId;
  readonly preview: NonNullable<ForkInboxRowView["preview"]>;
}) {
  const { attachmentId, mimeType, name } = props.preview;
  const asset = useImageAssetUrlState(props.environmentId, {
    _tag: "attachment",
    attachmentId,
    mimeType,
    ...(name ? { fileName: name } : {}),
    disposition: "inline",
  });
  const [isBroken, setBroken] = useState(false);
  if (isBroken || asset._tag === "Failure") return null;
  return (
    <View className="h-[42px] w-[60px] self-center overflow-hidden rounded-md bg-subtle">
      {asset._tag === "Success" ? (
        <Image
          // Its link changes with every start of the app. The file it leads to does not.
          source={{ uri: asset.url, cacheKey: attachmentId }}
          recyclingKey={attachmentId}
          contentFit="cover"
          cachePolicy="memory-disk"
          accessible={false}
          style={{ width: "100%", height: "100%" }}
          onError={() => setBroken(true)}
        />
      ) : null}
    </View>
  );
}

export function useInboxRowView(
  entry: ForkInboxEntry,
  options: { readonly own: boolean; readonly logos: boolean; readonly nowMs: number },
) {
  return forkInboxRowView(entry, {
    ...options,
    locale: useLocale(),
    formatTime: useInboxTime(),
    m: useMessages(),
  });
}

/** All a row shows of its kind, in its order, for a screen reader. */
export const inboxRowWords = (view: ForkInboxRowView) => [
  view.title,
  view.fact?.text,
  view.tile && [view.tile.day, view.tile.time].filter(Boolean).join(" "),
  view.detail,
  view.tail?.text,
  view.method,
];

/** The two lines of a request. The right edge keeps its room, so an amount is never cut. */
export function InboxRowContent(props: {
  readonly entry: ForkInboxEntry;
  readonly view: ForkInboxRowView;
  /** Whose it is, where the row has no words of its own. */
  readonly source: string;
  /** That it did not go out or its bot has it, which matters more than what it is about. */
  readonly state: ReactNode;
  /** When it is due, or who waits for it. */
  readonly due: ReactNode;
  readonly quick: ReactNode;
}) {
  const { entry, view, state, due, quick } = props;
  const { fact, tile, preview, method, lead, tail } = view;
  const { fontScale } = useWindowDimensions();
  // Text this large leaves no room beside the title.
  const stacked = fontScale >= 1.5;
  const isPictured = !state && (tile !== undefined || preview !== undefined);
  const corner =
    state ||
    (fact && (fact.strong || !due || fact.icon) ? (
      fact.strong ? (
        <AppText textRole="body" className="font-t3-medium tabular-nums">
          {fact.text}
        </AppText>
      ) : (
        <Note note={fact} />
      )
    ) : (
      due
    ));
  const beneath = corner === due ? null : due;
  const below =
    quick || beneath || method ? (
      <View className="min-h-[20px] flex-row items-center gap-2">
        {quick}
        {beneath}
        {method ? <PaymentIcon method={method} link={undefined} /> : null}
      </View>
    ) : null;
  return (
    <View className={cn("min-w-0 flex-1", stacked ? "gap-0.5" : "flex-row gap-3")}>
      <View className={stacked ? undefined : "min-w-0 flex-1"}>
        <AppText
          textRole="body"
          numberOfLines={stacked ? 3 : 1}
          className="font-t3-medium text-foreground"
        >
          {view.title}
        </AppText>
        <View className={cn("min-h-[20px] flex-row items-center gap-2", stacked && "flex-wrap")}>
          <View className="shrink flex-row items-center gap-1">
            {view.careful ? (
              <SymbolView
                name="exclamationmark.triangle"
                size={12}
                weight="medium"
                tintColorClassName="accent-foreground"
              />
            ) : null}
            <AppText
              textRole="footnote"
              numberOfLines={stacked ? 2 : 1}
              className={cn(
                "shrink",
                view.careful ? "font-t3-medium text-foreground" : "text-foreground-muted",
              )}
            >
              {view.detail ??
                [lead, props.source, tail && !tail.icon ? tail.text : null]
                  .filter(Boolean)
                  .join(" · ")}
            </AppText>
          </View>
          {tail && (tail.icon || view.detail) ? <Note note={tail} /> : null}
          {isPictured ? quick : null}
        </View>
      </View>
      {isPictured ? (
        <View className="flex-row items-center gap-2">
          {due}
          {tile ? (
            <View className="min-h-[42px] min-w-[70px] items-center justify-center rounded-md bg-adaptive-sky-500-a12-a16 px-1.5">
              <AppText
                textRole="footnote"
                className="font-t3-medium tabular-nums text-adaptive-sky-700-300"
              >
                {tile.day}
              </AppText>
              {tile.time ? (
                <AppText textRole="footnote" className="font-t3-medium tabular-nums">
                  {tile.time}
                </AppText>
              ) : null}
            </View>
          ) : (
            <Preview
              key={preview!.attachmentId}
              preview={preview!}
              environmentId={entry.environmentId}
            />
          )}
        </View>
      ) : (
        <View className={stacked ? "flex-row flex-wrap items-center gap-x-3" : "items-end"}>
          <View className="min-h-[23px] justify-center">{corner}</View>
          {below}
        </View>
      )}
    </View>
  );
}
