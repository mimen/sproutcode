<!-- This repo is public. Pictures use test data only. PRs to pingdotgg/t3code use upstream's own template instead. -->

## Problem

<!-- What goes wrong for the person, and how to make it happen. For a feature, what they can't do today. -->

## Change

<!-- How this fixes it, in plain words. File and function names only where a reviewer needs them. -->

## Surfaces

<!-- For each: "done", "same code, not run", or why it doesn't apply. Reasons that count are in docs/internals/18_client-parity.md. -->

- **Web / desktop:**
- **Mobile (`apps/mobile`):**
- **Nitro (`apps/mobile-nitro`):** on hold, see AGENTS.md
- **Shared logic (`client-runtime`):**
- **Agents (MCP tool):**

## Scope

- **In:** <!-- What this PR covers. More than one unrelated fix belongs in separate PRs. -->
- **Left out:** <!-- What you chose not to do or fix, and why, or "Nothing" -->

## Verification

<!-- What you ran and what you saw. "Tests pass" is not enough.
Use the least that proves it. One before and after pair with the change marked is usually enough.
Record a clip only for a flow across several screens, or for motion and timing.
`proof pr` uploads the pictures from `proof run`, or your own with --before and --after.
Nothing looks different: write "No visible change: why" in place of the table. -->

| Before | After |
| ------ | ----- |
|        |       |

**Still broken:** <!-- What this doesn't fix, or "Nothing known" -->

## Risk

**Low / Medium / High.** <!-- Keep one. Then the worst case, whether a revert undoes it, and the file to read closely. -->

- **Needs a new TestFlight build?** <!-- No, or why -->
- **Upstream files touched:** <!-- Which, or "None" -->

<!-- End with the model and harness that did the work. -->
