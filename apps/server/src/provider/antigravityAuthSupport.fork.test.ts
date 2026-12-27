import { describe, expect, it } from "@effect/vitest";

import {
  type AntigravityProfile,
  buildAntigravityAcpSpawnInput,
} from "./antigravityAuthSupport.ts";

describe("Antigravity process environment", () => {
  const profile: AntigravityProfile = {
    platform: "linux",
    geminiHome: "/t3/userdata/providers/antigravity/profile",
    acpDirectory: "/t3/userdata/providers/antigravity/profile/antigravity-acp",
    tokenPath: "/t3/userdata/providers/antigravity/profile/antigravity-acp/acp_token.json",
    browserCommand: "managed-browser-helper",
  };

  it("strips ambient credential env vars including empty values while keeping SSH_AUTH_SOCK", () => {
    const env =
      buildAntigravityAcpSpawnInput({
        installation: { executablePath: "/usr/bin/agy" },
        profile,
        cwd: "/project",
        baseEnv: {
          HOME: "/home/developer",
          PATH: "/usr/bin",
          SSH_AUTH_SOCK: "/tmp/ssh-agent.sock",
          OP_SERVICE_ACCOUNT_TOKEN: "ops_secret",
          ANTHROPIC_API_KEY: "sk-ant-secret",
          GOG_KEYRING_PASSWORD: "ring-password",
          CLIPROXY_API_KEY: "",
          CUSTOM_SECRET: "",
          my_pat: "pat-value",
          SERVICE_CREDS_FILE: "/creds",
          MY_AUTH_HEADER: "bearer",
        },
        auth: {
          authMethod: "gemini-api-key",
          apiKey: "configured-gemini-key",
          gcpProject: "",
          gcpLocation: "",
        },
      }).env ?? {};

    expect(env.HOME).toBe("/home/developer");
    expect(env.PATH).toBe("/usr/bin");
    expect(env.SSH_AUTH_SOCK).toBe("/tmp/ssh-agent.sock");
    expect(env.GEMINI_API_KEY).toBe("configured-gemini-key");

    for (const key of [
      "OP_SERVICE_ACCOUNT_TOKEN",
      "ANTHROPIC_API_KEY",
      "GOG_KEYRING_PASSWORD",
      "CLIPROXY_API_KEY",
      "CUSTOM_SECRET",
      "my_pat",
      "SERVICE_CREDS_FILE",
      "MY_AUTH_HEADER",
    ]) {
      expect(Object.hasOwn(env, key)).toBe(false);
    }
  });
});
