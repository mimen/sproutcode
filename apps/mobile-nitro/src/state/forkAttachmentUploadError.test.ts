import { ConnectionTransientError } from "@t3tools/client-runtime/connection";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";

import { forkClassifyUploadFailure } from "./forkAttachmentUploadError.ts";

const isConnectionTransientError = Schema.is(ConnectionTransientError);

it("returns ConnectionTransientError with short detail when cached file is still readable on iOS (V1)", async () => {
  const copyCacheFile = vi.fn(async () => "file:///probe");
  const removeCacheFiles = vi.fn(async () => undefined);

  const error = await forkClassifyUploadFailure(
    { path: "composer-attachments/photo.png", sizeBytes: 1024 },
    "Could not upload 'photo.png'. Check the connection and retry.",
    new Error("NSError NSURLErrorDomain -1005"),
    {
      os: "ios",
      platform: { copyCacheFile, removeCacheFiles },
      uuid: () => "probe-1",
    },
  );

  expect(isConnectionTransientError(error)).toBe(true);
  expect(error.message).toBe("Could not upload 'photo.png'. Check the connection and retry.");
  expect(copyCacheFile).toHaveBeenCalledWith(
    "composer-attachments/photo.png",
    "composer-attachments/photo.png.probe-probe-1",
  );
  expect(removeCacheFiles).toHaveBeenCalledWith("composer-attachments/photo.png.probe-probe-1");
});

it("returns a permanent Error when cached file is missing on iOS or Android (V1)", async () => {
  const iosMissing = await forkClassifyUploadFailure(
    { path: "composer-attachments/gone.png", sizeBytes: 1024 },
    "Could not upload 'gone.png'. Check the connection and retry.",
    new Error("file missing"),
    {
      os: "ios",
      platform: {
        copyCacheFile: async () => {
          throw new Error("ENOENT");
        },
        removeCacheFiles: async () => undefined,
      },
      uuid: () => "probe-1",
    },
  );
  expect(isConnectionTransientError(iosMissing)).toBe(false);

  const androidMissing = await forkClassifyUploadFailure(
    { path: "composer-attachments/gone.png", sizeBytes: 1024 },
    "Could not upload 'gone.png'. Check the connection and retry.",
    new Error("file missing"),
    {
      os: "android",
      platform: { cacheFilesSize: async () => 0 },
    },
  );
  expect(isConnectionTransientError(androidMissing)).toBe(false);

  const androidPresent = await forkClassifyUploadFailure(
    { path: "composer-attachments/present.png", sizeBytes: 1024 },
    "Could not upload 'present.png'. Check the connection and retry.",
    new Error("socket closed"),
    {
      os: "android",
      platform: { cacheFilesSize: async () => 1024 },
    },
  );
  expect(isConnectionTransientError(androidPresent)).toBe(true);
});
