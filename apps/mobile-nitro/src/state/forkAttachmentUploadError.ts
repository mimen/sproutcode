import { ConnectionTransientError } from "@t3tools/client-runtime/connection";
import { Platform } from "nitro-ui-core";

import { randomUUID, t3Platform } from "../platform/native.ts";

interface UploadProbePlatform {
  readonly cacheFilesSize?: (filePath: string) => Promise<number>;
  readonly copyCacheFile?: (filePath: string, destination: string) => Promise<string>;
  readonly removeCacheFiles?: (filePath: string) => Promise<void>;
}

/**
 * Classifies a failed upload as transient when the cached file is still readable on disk.
 * Uses `copyCacheFile` + cleanup on iOS because `cacheFilesSize` returns 0 for a single file.
 */
export async function forkClassifyUploadFailure(
  path: string,
  sizeBytes: number,
  detail: string,
  cause: unknown,
  probe?: {
    readonly os?: string;
    readonly platform?: UploadProbePlatform;
    readonly uuid?: () => string;
  },
): Promise<Error> {
  if (await isCachedFilePresent(path, sizeBytes, probe)) {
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
  probe?: {
    readonly os?: string;
    readonly platform?: UploadProbePlatform;
    readonly uuid?: () => string;
  },
): Promise<boolean> {
  try {
    const os = probe?.os ?? Platform.OS;
    const platform = (probe?.platform ?? t3Platform()) as UploadProbePlatform;
    if (os === "android" && sizeBytes > 0 && typeof platform.cacheFilesSize === "function") {
      return (await platform.cacheFilesSize(path)) > 0;
    }
    if (typeof platform.copyCacheFile !== "function") return false;
    const target = `${path}.probe-${(probe?.uuid ?? randomUUID)()}`;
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
