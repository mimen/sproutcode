// fork: comma-drafts
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import * as ProcessRunner from "../processRunner.ts";
import { readCredential } from "./commaCredential.ts";

const op = (run: (field: string) => { code: number; stdout?: string; stderr?: string }) =>
  ProcessRunner.ProcessRunner.of({
    run: ({ args }) =>
      Effect.sync(() => ({ stdout: "", stderr: "", ...run(args[1]!.split("/").at(-1)!) })) as never,
  });

it.effect("a 1Password rate limit is named, instead of saying Comma is not set up", () =>
  Effect.gen(function* () {
    const error = yield* readCredential(
      op(() => ({
        code: 1,
        stderr: "[ERROR] Too many requests. Your client has been rate-limited.",
      })),
    ).pipe(Effect.flip);
    expect(error.message).toContain("1Password has reached its request limit");
    expect(error.message).not.toContain("not set up");
  }),
);

it.effect("another refusal does not repeat what op printed", () =>
  Effect.gen(function* () {
    const error = yield* readCredential(
      op(() => ({ code: 1, stderr: "account secret-name is locked" })),
    ).pipe(Effect.flip);
    expect(error.message).toContain("would not give out the Comma key");
    expect(error.message).not.toContain("secret-name");
  }),
);

it.effect("reads the three fields", () =>
  Effect.gen(function* () {
    const config = yield* readCredential(op((field) => ({ code: 0, stdout: `${field}-value\n` })));
    expect(config).toEqual({
      secret: "credential-value",
      apiOrigin: "url-value",
      appOrigin: "app-value",
    });
  }),
);
