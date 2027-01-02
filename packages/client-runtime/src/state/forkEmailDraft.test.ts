import { describe, expect, it } from "vite-plus/test";

import { commaDraftFailureLine } from "./forkBots.ts";
import {
  emailAddressListsEqual,
  emailDraftLinkInfo,
  emailDraftSendTarget,
  formatEmailAddressList,
  isEditableEmailDraft,
  parseEmailAddressList,
  shouldSkipCommaConversation,
  validateEmailDraftRecipients,
} from "./forkEmailDraft.ts";

describe("forkEmailDraft", () => {
  it("recognizes editable email drafts only for gmail drafts with explicit to recipients", () => {
    expect(isEditableEmailDraft({ platform: "gmail", to: ["dave@agency.com"] })).toBe(true);
    expect(isEditableEmailDraft({ platform: "gmail", to: [] })).toBe(true);
    expect(isEditableEmailDraft({ platform: "gmail" })).toBe(false);
    expect(isEditableEmailDraft({ platform: "imessage", to: ["+15551234567"] })).toBe(false);
  });

  it("parses comma-, semicolon-, and newline-separated addresses including display names", () => {
    expect(
      parseEmailAddressList(
        'Dave Smith <dave@agency.com>, soraya@music.co; "Badger Booking" <booking@badger.uk>\nfletch@label.io',
      ),
    ).toEqual({
      addresses: [
        "Dave Smith <dave@agency.com>",
        "soraya@music.co",
        "Badger Booking <booking@badger.uk>",
        "fletch@label.io",
      ],
      invalid: [],
    });
  });

  it("flags malformed addresses and empty To fields", () => {
    expect(validateEmailDraftRecipients("   ", "")).toMatchObject({
      ok: false,
      reason: "empty_to",
    });
    expect(validateEmailDraftRecipients("dave@agency.com, not-an-email", "")).toMatchObject({
      ok: false,
      reason: "invalid_to",
      invalid: ["not-an-email"],
    });
    expect(validateEmailDraftRecipients("dave@agency.com", "bad@local")).toMatchObject({
      ok: false,
      reason: "invalid_cc",
      invalid: ["bad@local"],
    });
    expect(
      validateEmailDraftRecipients("dave@agency.com", "team@afternoonumbrellafriends.com"),
    ).toEqual({
      ok: true,
      to: ["dave@agency.com"],
      cc: ["team@afternoonumbrellafriends.com"],
    });
  });

  it("compares email address lists case-insensitively and formats them cleanly", () => {
    expect(emailAddressListsEqual(["Dave@Agency.com"], ["dave@agency.com"])).toBe(true);
    expect(emailAddressListsEqual(["dave@agency.com"], ["james@agency.com"])).toBe(false);
    expect(formatEmailAddressList(["dave@agency.com", "sam@agency.com"])).toBe(
      "dave@agency.com, sam@agency.com",
    );
  });

  it("resolves link labels and conversation-skip behavior for Gmail vs Comma drafts", () => {
    expect(emailDraftLinkInfo({ url: "" })).toBeNull();
    expect(
      emailDraftLinkInfo({ url: "https://mail.google.com/mail/u/0/#drafts?compose=r123" }),
    ).toEqual({
      url: "https://mail.google.com/mail/u/0/#drafts?compose=r123",
      kind: "gmail",
    });
    expect(emailDraftLinkInfo({ url: "https://comma.example/c/123" })).toEqual({
      url: "https://comma.example/c/123",
      kind: "comma",
    });
    expect(
      shouldSkipCommaConversation({
        platform: "gmail",
        conversationId: "gmail:milad@auf.com:r123",
        to: ["dave@agency.com"],
        url: "https://mail.google.com/mail/?authuser=milad%40auf.com#drafts/m1",
      }),
    ).toBe(true);
    expect(
      shouldSkipCommaConversation({
        platform: "gmail",
        conversationId: "gmail:milad@auf.com:r123",
        to: ["dave@agency.com"],
        gmailThreadId: "thread-1",
        url: "https://mail.google.com/mail/?authuser=milad%40auf.com#drafts/m1",
      }),
    ).toBe(false);
    expect(
      shouldSkipCommaConversation({
        platform: "imessage",
        conversationId: "new:imessage:+18055550199",
        newConversation: true,
        url: "https://comma.example/new-chat?draftId=d1",
      }),
    ).toBe(true);
    expect(
      shouldSkipCommaConversation({
        platform: "imessage",
        conversationId: "conv-123",
        url: "https://comma.example/c/123",
      }),
    ).toBe(false);
  });

  it("maps standardized new-thread delivery failures cleanly", () => {
    const plain = ((value: unknown) =>
      typeof value === "string" ? value : String(value)) as Parameters<
      typeof commaDraftFailureLine
    >[1];
    expect(
      commaDraftFailureLine(
        {
          platform: "imessage",
          draftDelivery: { state: "failed", at: 1, reason: "Invalid phone number or email" },
        },
        plain,
      ),
    ).toBe("This wasn't sent. That phone number or email isn't valid.");
    expect(
      commaDraftFailureLine(
        {
          platform: "imessage",
          draftDelivery: {
            state: "failed",
            at: 1,
            reason: "This email is not registered on iMessage",
          },
        },
        plain,
      ),
    ).toBe("This wasn't sent. That email isn't registered on iMessage.");
    expect(
      commaDraftFailureLine(
        {
          platform: "imessage",
          draftDelivery: {
            state: "failed",
            at: 1,
            reason: "Could not check iMessage availability",
          },
        },
        plain,
      ),
    ).toBe("This wasn't sent. Comma couldn't check iMessage availability. Try again.");
  });

  it("derives accurate send targets from edited recipients", () => {
    expect(emailDraftSendTarget([])).toBeNull();
    expect(emailDraftSendTarget(["dave@agency.com"])).toBe("dave@agency.com");
    expect(emailDraftSendTarget(["Dave Smith <dave@agency.com>"])).toBe("Dave Smith");
    expect(emailDraftSendTarget(["dave@agency.com", "sam@agency.com"])).toBe("2 recipients");
  });
});
