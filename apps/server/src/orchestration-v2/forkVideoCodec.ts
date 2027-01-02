/**
 * Fork: whether an iPhone can play an .mp4 or .mov, read from the file's own index, so nothing has to
 * be installed for it and a large file costs a few small reads.
 */

/** Gives up to `length` bytes from `position`, and fewer at the end of the file. */
export type ReadAt = (position: number, length: number) => Promise<Uint8Array>;

interface Box {
  readonly type: string;
  /** Where what it holds begins and ends. */
  readonly from: number;
  readonly to: number;
}
/** More boxes than any real index has on the way to its tracks, so a broken file comes to an end. */
const MAX_BOXES = 4_000;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const fourcc = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(...bytes.subarray(at, at + 4));

/** Reads the boxes of a file, which lie in one another. */
function boxReader(read: ReadAt) {
  let left = MAX_BOXES;
  const children = async (from: number, to: number): Promise<readonly Box[]> => {
    const boxes: Box[] = [];
    for (let at = from; at + 8 <= to && left > 0; left -= 1) {
      const header = await read(at, 16);
      if (header.length < 8) break;
      const short = view(header).getUint32(0);
      // 1 puts the length after the name, and 0 runs to the end.
      const long = short === 1 && header.length === 16;
      const length = long ? Number(view(header).getBigUint64(8)) : short || to - at;
      if (length < (long ? 16 : 8) || at + length > to) break;
      boxes.push({ type: fourcc(header, 4), from: at + (long ? 16 : 8), to: at + length });
      at += length;
    }
    return boxes;
  };
  const inside = async (box: Box | undefined, type: string) =>
    box && (await children(box.from, box.to)).find((one) => one.type === type);
  return { children, inside };
}

/** How long a video plays, as its index says. Undefined where that cannot be read. */
export async function videoSeconds(read: ReadAt, size: number): Promise<number | undefined> {
  const { children, inside } = boxReader(read);
  const moov = (await children(0, size)).find(({ type }) => type === "moov");
  const header = await inside(moov, "mvhd");
  if (!header) return undefined;
  const bytes = await read(header.from, 32);
  // Version 1 keeps its times in twice the room.
  const isLong = bytes[0] === 1;
  if (bytes.length < (isLong ? 32 : 20)) return undefined;
  const scale = view(bytes).getUint32(isLong ? 20 : 12);
  const length = isLong ? Number(view(bytes).getBigUint64(24)) : view(bytes).getUint32(16);
  const seconds = Math.round(length / scale);
  return Number.isSafeInteger(seconds) && seconds > 0 && seconds < 360_000 ? seconds : undefined;
}

/** The video formats in a file, by their four-letter names, each with its H.264 profile if any. */
async function videoFormats(read: ReadAt, size: number) {
  const { children, inside } = boxReader(read);
  const moov = (await children(0, size)).find(({ type }) => type === "moov");
  if (!moov) return [];
  const formats: { readonly type: string; readonly profile?: number }[] = [];
  for (const track of await children(moov.from, moov.to)) {
    if (track.type !== "trak") continue;
    const mdia = await inside(track, "mdia");
    const handler = await inside(mdia, "hdlr");
    if (!handler || fourcc(await read(handler.from, 12), 8) !== "vide") continue;
    const table = await inside(await inside(await inside(mdia, "minf"), "stbl"), "stsd");
    // After its version and count comes the first format, a box whose own fields take 78 bytes.
    const format = table && (await children(table.from + 8, table.to))[0];
    if (!format) continue;
    const avcC =
      format.type === "avc1"
        ? (await children(format.from + 78, format.to)).find(({ type }) => type === "avcC")
        : undefined;
    const profile = avcC && (await read(avcC.from, 2))[1];
    formats.push({ type: format.type, ...(profile === undefined ? {} : { profile }) });
  }
  return formats;
}

const NAMES: Readonly<Record<string, string>> = {
  av01: "AV1",
  vp08: "VP8",
  vp09: "VP9",
  hev1: "H.265 without the hvc1 tag",
  apcn: "ProRes",
  apch: "ProRes",
  apcs: "ProRes",
  apco: "ProRes",
  ap4h: "ProRes",
  ap4x: "ProRes",
};
/** Baseline, Main, Extended and High. The rest hold more color than the iPhone's decoder takes. */
const H264_PROFILES = new Set([66, 77, 88, 100]);

/** Why an iPhone would not play it, in two or three words, or null where it would. */
export async function unplayableOnPhone(read: ReadAt, size: number): Promise<string | null> {
  const formats = await videoFormats(read, size);
  if (formats.length === 0) return "no video track that can be read";
  for (const { type, profile } of formats) {
    if (type === "hvc1") continue;
    if (type !== "avc1") return NAMES[type] ?? `the format ${type.trim()}`;
    if (profile !== undefined && !H264_PROFILES.has(profile))
      return "H.264 with more color than 8-bit 4:2:0";
  }
  return null;
}
