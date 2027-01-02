import type { ForkInboxRowView } from "@t3tools/client-runtime/state/fork-inbox-row";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useEffect, useState } from "react";

import { useAssetUrlState } from "../../assets/assetUrls";

/**
 * A row's picture, loaded once. A link to a file is signed anew every hour and after each reload, so
 * the browser would fetch the whole file again for it. A small copy is kept by the file's id instead.
 */
const CACHE = "t3code:inbox-previews";
const KEPT = 300;
const WIDTH = 120;
const HEIGHT = 84;

const held = new Map<string, string>();
const addressOf = (key: string) => `/inbox-previews/${encodeURIComponent(key)}`;
/** Missing where the page is not on a secure address. The picture is then loaded as it is. */
const openCache = async () => ("caches" in globalThis ? await caches.open(CACHE) : null);

async function readKept(key: string) {
  const kept = await (await openCache())?.match(addressOf(key));
  return kept ? await kept.text() : null;
}

async function keep(key: string, picture: string) {
  const cache = await openCache();
  if (!cache) return;
  await cache.put(addressOf(key), new Response(picture));
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - KEPT)).map((old) => cache.delete(old)));
}

/** The middle of the picture, as large as a sharp screen shows it in a row. */
async function shrink(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The picture answered ${response.status}.`);
  const bitmap = await createImageBitmap(await response.blob());
  const scale = Math.max(WIDTH / bitmap.width, HEIGHT / bitmap.height);
  const [width, height] = [bitmap.width * scale, bitmap.height * scale];
  const canvas = Object.assign(document.createElement("canvas"), { width: WIDTH, height: HEIGHT });
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
  bitmap.close();
  return canvas.toDataURL("image/webp", 0.85);
}

export function useInboxPreview(
  environmentId: EnvironmentId,
  { attachmentId, mimeType, name }: NonNullable<ForkInboxRowView["preview"]>,
) {
  const key = `${environmentId}\n${attachmentId}`;
  const [src, setSrc] = useState(() => held.get(key) ?? null);
  const [isMissing, setMissing] = useState(false);
  const asset = useAssetUrlState(
    environmentId,
    isMissing && src === null
      ? {
          _tag: "attachment",
          attachmentId,
          mimeType,
          ...(name ? { fileName: name } : {}),
          disposition: "inline",
        }
      : null,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the browser's own cache, which only answers later
  useEffect(() => {
    if (src !== null || isMissing) return;
    let isGone = false;
    void readKept(key)
      .catch(() => null)
      .then((kept) => {
        if (kept) held.set(key, kept);
        if (isGone) return;
        if (kept) setSrc(kept);
        else setMissing(true);
      });
    return () => {
      isGone = true;
    };
  }, [key, src, isMissing]);
  const url = isMissing && asset._tag === "Success" ? asset.url : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the file once its link is there
  useEffect(() => {
    if (src !== null || url === null) return;
    let isGone = false;
    void shrink(url).then(
      (small) => {
        held.set(key, small);
        void keep(key, small).catch(() => undefined);
        if (!isGone) setSrc(small);
      },
      // Another machine may not let this page read the file, only show it.
      () => !isGone && setSrc(url),
    );
    return () => {
      isGone = true;
    };
  }, [key, src, url]);
  return { src, failed: isMissing && src === null && asset._tag === "Failure" };
}
