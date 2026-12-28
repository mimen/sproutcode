// oxlint-disable effecttsgo/node-builtin-import -- The copy reads from the descriptor that was checked.
import * as NodeFSP from "node:fs/promises";
import * as NodeOS from "node:os";

import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkUpdateDetail, ForkUpdateDetailInput } from "@t3tools/contracts/forkUpdates";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { openMediaFile, realPathWithoutNativeResolver } from "../assets/MediaFile.ts";
import { createAttachmentId } from "../attachmentStore.ts";
import { makeIsServerInternalPath } from "../auth/serverInternalPaths.ts";
import * as ServerConfig from "../config.ts";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";

const MAX_BYTES = 50 * 1024 * 1024;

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
  ".webm": { mimeType: "video/webm", is: starts(0x1a, 0x45, 0xdf, 0xa3) },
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
  input: Extract<ForkUpdateDetailInput, { type: "file" }>,
) {
  const path = yield* Path.Path;
  const { attachmentsDir } = yield* ServerConfig.ServerConfig;
  if (!path.isAbsolute(input.path)) return yield* refuse("Pass an absolute path.");
  const file = path.resolve(input.path);
  const extension = path.extname(file).toLowerCase();
  const type = TYPES[extension];
  if (!type)
    return yield* refuse(`Only ${Object.keys(TYPES).join(", ")} files can go with an update.`);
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
  if (opened.info.size > BigInt(MAX_BYTES)) return yield* refuse("The file is over 50 MB.");
  const bytes = yield* Effect.tryPromise({
    try: async () => {
      // One more than allowed, for a file that grew since.
      const buffer = new Uint8Array(Math.min(Number(opened.info.size), MAX_BYTES) + 1);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await opened.handle.read(
          buffer,
          length,
          buffer.length - length,
          length,
        );
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      return buffer.subarray(0, length);
    },
    catch: () => refuse("The file could not be read."),
  });
  if (BigInt(bytes.length) !== opened.info.size)
    return yield* refuse("The file changed while it was read. Try again.");
  if (!type.is(bytes)) return yield* refuse(`The file is not what ${extension} says it is.`);
  const isImage = type.mimeType.startsWith("image/");
  const attachmentId = createAttachmentId(threadId, isImage ? undefined : extension);
  if (!attachmentId) return yield* refuse("The file could not be saved.");
  yield* Effect.tryPromise({
    try: () =>
      NodeFSP.writeFile(path.join(attachmentsDir, `${attachmentId}${extension}`), bytes, {
        flag: "wx",
        mode: 0o600,
      }),
    catch: () => refuse("The file could not be saved."),
  });
  return {
    type: "file",
    attachmentId,
    name: path.basename(file),
    mimeType: type.mimeType,
    alt: input.alt,
  } satisfies ForkUpdateDetail;
}, Effect.scoped);
