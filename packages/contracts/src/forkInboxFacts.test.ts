import { describe, expect, it } from "vite-plus/test";

import { normalizeForkEscapedNewlines, withForkFacts, withoutForkFacts } from "./forkInboxFacts.ts";

describe("normalizeForkEscapedNewlines", () => {
  it("unescapes double-escaped prose newlines while preserving inline code spans", () => {
    const raw =
      "Right now `fork-release.yml` runs `Check`.\\n\\nOptions:\\n- **Dedicate i9** (keep `\\n` literal)\\n- **Route via fq**\\n\\nRecommendation: Remove `fork-check`.";
    expect(normalizeForkEscapedNewlines(raw)).toBe(
      "Right now `fork-release.yml` runs `Check`.\n\nOptions:\n- **Dedicate i9** (keep `\\n` literal)\n- **Route via fq**\n\nRecommendation: Remove `fork-check`.",
    );
  });

  it("handles numbered list items and CRLF escapes when no real newlines exist", () => {
    const raw = "Three fixes:\\r\\n1. **First**\\n2. **Second**";
    expect(normalizeForkEscapedNewlines(raw)).toBe("Three fixes:\n1. **First**\n2. **Second**");
  });

  it("leaves strings with real newlines untouched", () => {
    const real = "Line one.\nSplit on \\n in the parser.";
    expect(normalizeForkEscapedNewlines(real)).toBe(real);
  });

  it("leaves single-line code references and Windows paths untouched", () => {
    expect(normalizeForkEscapedNewlines("Should we split on `\\n` or `\\r\\n`?")).toBe(
      "Should we split on `\\n` or `\\r\\n`?",
    );
    expect(normalizeForkEscapedNewlines("Move files out of C:\\new_folder before syncing.")).toBe(
      "Move files out of C:\\new_folder before syncing.",
    );
  });

  it("normalizes through withForkFacts and withoutForkFacts", () => {
    const raw = "Summary.\\n\\n- First step\\n- Second step";
    const facts = [{ label: "Host", value: "i9" }] as const;
    const stored = withForkFacts(raw, facts);
    expect(stored).toBe("Summary.\n\n- First step\n- Second step\n\n- **Host:** i9");
    expect(withoutForkFacts(raw, undefined)).toBe("Summary.\n\n- First step\n- Second step");
  });
});
