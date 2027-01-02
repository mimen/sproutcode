import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

import { expandHomePath } from "../os-jank.ts";
import * as ServerSettings from "../serverSettings.ts";

/** Fork: bots. The folder their files stand in, read fresh on every call, or null while there is none. */
export const makeForkBotsDirectory = Effect.gen(function* () {
  const path = yield* Path.Path;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  return serverSettings.getSettings.pipe(
    Effect.flatMap((settings) =>
      settings.forkBotsDirectory === ""
        ? Effect.succeed(null)
        : expandHomePath(settings.forkBotsDirectory).pipe(
            Effect.map((dir) => path.resolve(dir)),
            Effect.provideService(Path.Path, path),
          ),
    ),
    Effect.catch((cause) =>
      Effect.logWarning("bots: settings read failed", { cause }).pipe(Effect.as(null)),
    ),
  );
});
