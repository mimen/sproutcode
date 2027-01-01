import { assert, describe, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";

import { findCrossThreadMatches, formatCrossThreadAdvisory } from "./forkOpenRequests.ts";

describe("cross-thread Inbox overlap advisory", () => {
  const caller = ThreadId.make("thread:audit");
  const models = ThreadId.make("thread:models");
  const finance = ThreadId.make("thread:finance");

  it("flags open and recently answered similar questions from other threads", () => {
    const matches = findCrossThreadMatches({
      threadId: caller,
      questions: [
        {
          title: "Downgrade Google Ultra plan for Neon bots",
          question: "Should we keep Gemini Neon bots on the downgraded Google Ultra plan?",
        },
      ],
      open: [
        {
          threadId: caller,
          category: "decision",
          title: "Downgrade Google Ultra plan for Neon bots",
          createdAt: "2027-01-01T10:00:00.000Z",
          thread: "Agent audit",
        },
        {
          threadId: finance,
          category: "decision",
          title: "Pay Mateo Navarro $750 NYE sound advance",
          createdAt: "2027-01-01T09:00:00.000Z",
          thread: "Pluto",
        },
      ],
      history: [
        {
          threadId: models,
          category: "decision",
          title: "Keep Gemini Neon bots on downgraded Google Ultra plan",
          outcome: "answered",
          closedAt: "2026-12-28T18:00:00.000Z",
          thread: "Models",
        },
      ],
    });

    assert.deepEqual(matches, [
      {
        title: "Keep Gemini Neon bots on downgraded Google Ultra plan",
        thread: "Models",
        state: "answered",
        date: "2026-12-28",
      },
    ]);
    assert.equal(
      formatCrossThreadAdvisory(matches),
      ' Possible overlap in another thread (advisory only; never counts as a yes): "Keep Gemini Neon bots on downgraded Google Ultra plan" was answered in "Models" (2026-12-28).',
    );
  });

  it("matches exact repository#number PR references without false-matching unrelated PRs or access cards", () => {
    const matches = findCrossThreadMatches({
      threadId: caller,
      questions: [
        {
          question: "Ship the deprioritized toggle?",
          pullRequest: { repository: "mimen/sproutcode", number: 130 },
        },
      ],
      open: [
        {
          threadId: models,
          category: "access",
          title: "Sign in to mimen/sproutcode#130",
          createdAt: "2027-01-01T10:00:00.000Z",
          thread: "Models",
        },
        {
          threadId: finance,
          category: "review",
          title: "Ship mimen/sproutcode#131",
          createdAt: "2027-01-01T10:00:00.000Z",
          thread: "Inbox",
        },
        {
          threadId: finance,
          category: "review",
          title: "Ship mimen/sproutcode#130",
          createdAt: "2027-01-01T11:00:00.000Z",
          thread: "T3 Fork Lead",
        },
      ],
      history: [],
    });

    assert.deepEqual(matches, [
      {
        title: "Ship mimen/sproutcode#130",
        thread: "T3 Fork Lead",
        state: "open",
        date: "2027-01-01",
      },
    ]);
  });

  it("does not trigger on generic boilerplate words or dismissed/withdrawn items", () => {
    const matches = findCrossThreadMatches({
      threadId: caller,
      questions: [{ question: "Should we approve and send this update to the user today?" }],
      open: [
        {
          threadId: models,
          category: "decision",
          title: "Approve and send update to user today",
          createdAt: "2027-01-01T10:00:00.000Z",
          thread: "Models",
        },
      ],
      history: [
        {
          threadId: finance,
          category: "decision",
          title: "Pay Mateo Navarro $750 NYE sound advance",
          outcome: "dismissed",
          closedAt: "2027-01-01T08:00:00.000Z",
          thread: "Pluto",
        },
      ],
    });

    assert.deepEqual(matches, []);
    assert.equal(formatCrossThreadAdvisory(matches), "");
  });
});
