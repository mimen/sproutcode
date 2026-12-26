import { ConnectionTransientError } from "@t3tools/client-runtime/connection";

interface UploadProbePlatform {
  readonly cacheFilesSize?: (filePath: string) => Promise<number>;
  readonly copyCacheFile?: (filePath: string, destination: string) => Promise<string>;
  readonly removeCacheFiles?: (filePath: string) => Promise<void>;
}

interface UploadFailureProbe {
  readonly os: string;
  readonly platform: UploadProbePlatform;
  readonly uuid?: () => string;
}

/**
 * Classifies a failed upload as transient when the cached file is still readable on disk.
 * Uses `copyCacheFile` + cleanup on iOS because `cacheFilesSize` returns 0 for a single file.
 */
export async function forkClassifyUploadFailure(
  attachment: { readonly path: string; readonly sizeBytes: number },
  detail: string,
  cause: unknown,
  probe: UploadFailureProbe,
): Promise<Error> {
  if (await isCachedFilePresent(attachment.path, attachment.sizeBytes, probe)) {
    return new ConnectionTransientError({
      reason: "remote-unavailable",
      detail,
    });
  }
  return new Error(detail, { cause });
}

async function isCachedFilePresent(
  path: string,
  sizeBytes: number,
  probe: UploadFailureProbe,
): Promise<boolean> {
  try {
    const { os, platform } = probe;
    if (os === "android" && sizeBytes > 0 && typeof platform.cacheFilesSize === "function") {
      return (await platform.cacheFilesSize(path)) > 0;
    }
    if (typeof platform.copyCacheFile !== "function") return false;
    const target = `${path}.probe-${probe.uuid?.() ?? "check"}`;
    try {
      await platform.copyCacheFile(path, target);
      return true;
    } finally {
      if (typeof platform.removeCacheFiles === "function") {
        await platform.removeCacheFiles(target).catch(() => undefined);
      }
    }
  } catch {
    return false;
  }
}
