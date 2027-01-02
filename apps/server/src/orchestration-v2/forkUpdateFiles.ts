// oxlint-disable effecttsgo/node-builtin-import -- The copy reads from the descriptor that was checked.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";

import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkMediaPiece } from "@t3tools/contracts/forkMedia";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { openMediaFile, realPathWithoutNativeResolver } from "../assets/MediaFile.ts";
import { FreeDiskBytes } from "../assets/AttachmentUpload.ts";
import { createAttachmentId } from "../attachmentStore.ts";
import { makeIsServerInternalPath } from "../auth/serverInternalPaths.ts";
import * as ServerConfig from "../config.ts";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";
import { unplayableOnPhone, videoSeconds } from "./forkVideoCodec.ts";

const MB = 1024 * 1024;
const MAX_BYTES = 50 * MB;
/** A viewing copy of a long video. It is streamed to the apps and never read whole here. */
const MAX_VIDEO_BYTES = 500 * MB;
/** What stays free on the disk, as for the user's own large uploads. */
const FREE_BYTES = 1024 * MB;
const CHUNK_BYTES = MB;
/** Enough of a file to tell what it is. */
const HEAD_BYTES = 16;
const SEND_INSTEAD = "Send an .mp4 in H.264 with AAC sound, about 1080p.";

const ascii = (bytes: Uint8Array, at: number, text: string) =>
  Array.from(text).every((letter, index) => bytes[at + index] === letter.charCodeAt(0));
const starts =
  (...magic: readonly number[]) =>
  (bytes: Uint8Array) =>
    magic.every((byte, index) => bytes[index] === byte);
const isoMedia = (bytes: Uint8Array) => ascii(bytes, 4, "ftyp");
const riff = (kind: string) => (bytes: Uint8Array) =>
  ascii(bytes, 0, "RIFF") && ascii(bytes, 8, kind);

/** What an update can show, and how its first bytes must look. A name alone proves nothing. */
const TYPES: Readonly<
  Record<string, { readonly mimeType: string; readonly is: (bytes: Uint8Array) => boolean }>
> = {
  ".png": { mimeType: "image/png", is: starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) },
  ".jpg": { mimeType: "image/jpeg", is: starts(0xff, 0xd8, 0xff) },
  ".jpeg": { mimeType: "image/jpeg", is: starts(0xff, 0xd8, 0xff) },
  ".gif": { mimeType: "image/gif", is: (bytes) => ascii(bytes, 0, "GIF8") },
  ".webp": { mimeType: "image/webp", is: riff("WEBP") },
  ".mp4": { mimeType: "video/mp4", is: isoMedia },
  ".mov": { mimeType: "video/quicktime", is: isoMedia },
  ".mp3": {
    mimeType: "audio/mpeg",
    is: (bytes) => ascii(bytes, 0, "ID3") || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0),
  },
  ".m4a": { mimeType: "audio/mp4", is: isoMedia },
  ".wav": { mimeType: "audio/wav", is: riff("WAVE") },
  ".pdf": { mimeType: "application/pdf", is: (bytes) => ascii(bytes, 0, "%PDF-") },
};

/** Why a file did not go along, in words for its bot. */
export class ForkUpdateFileRefused extends Schema.TaggedError<ForkUpdateFileRefused>()(
  "ForkUpdateFileRefused",
  { message: Schema.String },
) {}
const refuse = (message: string) => new ForkUpdateFileRefused({ message });

/**
 * Copies a file a bot names into T3's attachments, where every client can already read it. The path
 * comes from a bot, so it must be a plain file, without a link on the way, in the bot's own working
 * folder or the temp folder, and must be what its name says.
 */
export const copyForkUpdateFile = Effect.fn("ForkUpdateFiles.copy")(function* (
  threadId: ThreadId,
  workspaceRoot: string | undefined,
  input: {
    readonly path: string;
    readonly alt: string;
    /** It goes in the viewer, which shows pictures and videos. */
    readonly isMedia?: boolean;
  },
) {
  const path = yield* Path.Path;
  const { attachmentsDir } = yield* ServerConfig.ServerConfig;
  if (!path.isAbsolute(input.path)) return yield* refuse("Pass an absolute path.");
  const file = path.resolve(input.path);
  const extension = path.extname(file).toLowerCase();
  const type = TYPES[extension];
  if (extension === ".webm")
    return yield* refuse(`An iPhone can't play a .webm video. ${SEND_INSTEAD}`);
  if (!type || (input.isMedia && !/^(?:image|video)\//.test(type.mimeType)))
    return yield* refuse(
      input.isMedia
        ? "`media` takes .png, .jpg, .gif and .webp pictures, .mp4 and .mov videos, and html_render pages."
        : `Only ${Object.keys(TYPES).join(", ")} files can go with an update.`,
    );
  const places = [...(workspaceRoot ? [workspaceRoot] : []), NodeOS.tmpdir(), "/tmp"];
  let canonical: string | undefined;
  for (const place of places) {
    const root = path.resolve(place);
    const realRoot = yield* realPathWithoutNativeResolver(root);
    if (realRoot === null) continue;
    // The place itself may be a link, as /tmp is on macOS. Nothing under it may be.
    const under = [root, realRoot].find((base) => isWithinRoot(path, file, base));
    if (under === undefined) continue;
    canonical = path.join(realRoot, path.relative(under, file));
    break;
  }
  if (canonical === undefined)
    return yield* refuse("The file must be in your working folder or the temp folder.");
  const real = yield* realPathWithoutNativeResolver(canonical);
  if (real === null) return yield* refuse("There is no file there.");
  if (real !== canonical) return yield* refuse("The path goes through a link. Pass the real file.");
  const isServerInternalPath = yield* makeIsServerInternalPath;
  if (yield* isServerInternalPath(real)) return yield* refuse("T3's own files cannot be shared.");
  const opened = yield* openMediaFile(real).pipe(Effect.orElseSucceed(() => null));
  if (!opened) return yield* refuse("It is not a file that can be read.");
  const isVideo = type.mimeType.startsWith("video/");
  const limit = isVideo ? MAX_VIDEO_BYTES : MAX_BYTES;
  if (opened.info.size > BigInt(limit))
    return yield* refuse(
      `The file is over ${limit / MB} MB.${isVideo ? ` ${SEND_INSTEAD} Keep the original where it is.` : ""}`,
    );
  const size = Number(opened.info.size);
  const readAt = async (position: number, length: number) => {
    const { buffer, bytesRead } = await opened.handle.read(
      new Uint8Array(length),
      0,
      length,
      position,
    );
    return buffer.subarray(0, bytesRead);
  };
  const reading = <A>(read: () => Promise<A>) =>
    Effect.tryPromise({ try: read, catch: () => refuse("The file could not be read.") });
  if (!type.is(yield* reading(() => readAt(0, HEAD_BYTES))))
    return yield* refuse(`The file is not what ${extension} says it is.`);
  if (isVideo) {
    const problem = yield* reading(() => unplayableOnPhone(readAt, size));
    if (problem !== null)
      return yield* refuse(`An iPhone can't play this video (${problem}). ${SEND_INSTEAD}`);
  }
  const seconds = isVideo ? yield* reading(() => videoSeconds(readAt, size)) : undefined;
  const attachmentId = createAttachmentId(
    threadId,
    type.mimeType.startsWith("image/") ? undefined : extension,
  );
  if (!attachmentId) return yield* refuse("The file could not be saved.");
  const freeBytes = yield* (yield* FreeDiskBytes)(attachmentsDir);
  if (freeBytes < size + FREE_BYTES)
    return yield* refuse(
      `This machine has too little disk space for it: ${Math.floor(freeBytes / MB)} MB free, and it needs ${Math.ceil(size / MB)} MB with 1 GB left over. Tell the user.`,
    );
  const target = path.join(attachmentsDir, `${attachmentId}${extension}`);
  const isCopied = yield* Effect.tryPromise({
    try: async (signal) => {
      const output = await NodeFSP.open(target, "wx", 0o600);
      let length = 0;
      try {
        const buffer = new Uint8Array(CHUNK_BYTES);
        // Reads on past the size it had, to notice a file that grew.
        while (length <= size && !signal.aborted) {
          const { bytesRead } = await opened.handle.read(buffer, 0, buffer.length, length);
          if (bytesRead === 0) break;
          await output.writeFile(buffer.subarray(0, bytesRead));
          length += bytesRead;
        }
        return length === size;
      } finally {
        await output.close();
        // Half a file is no use, and nothing would point at it to remove it later.
        if (length !== size) await NodeFSP.rm(target, { force: true });
      }
    },
    catch: () => refuse("The file could not be saved."),
  });
  if (!isCopied) return yield* refuse("The file changed while it was read. Try again.");
  return {
    type: "file",
    attachmentId,
    name: path.basename(file),
    mimeType: type.mimeType,
    alt: input.alt,
    bytes: size,
    ...(seconds === undefined ? {} : { seconds }),
  } satisfies ForkMediaPiece;
}, Effect.scoped);
