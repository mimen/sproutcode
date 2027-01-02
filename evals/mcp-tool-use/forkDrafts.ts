/** fork: inbox. What `t3_comma_draft` left, by the sample that called it. */
const written = new WeakMap<object, Record<string, unknown>>();

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A mocked result as T3 would give it after the agent rewrote a draft: the list has the new text, on
 * the card that took the old one's place.
 */
export function withWrittenDraft(
  sample: object,
  name: string,
  mock: unknown,
  input: unknown,
): unknown {
  if (!isRecord(mock) || !isRecord(input)) return mock;
  if (name === "t3_comma_draft" && mock.$error === undefined) {
    const { text, context } = input;
    const { requestId, recipients, ...answer } = mock;
    written.set(sample, {
      text,
      ...(context === undefined ? {} : { context }),
      ...(requestId === undefined ? {} : { requestId }),
    });
    // Several drafts in one sample: each is answered for the conversation it was written to.
    if (isRecord(recipients) && typeof input.to === "string" && recipients[input.to] !== undefined)
      return { ...answer, conversationId: input.to, recipient: recipients[input.to] };
    return mock;
  }
  const draft = written.get(sample);
  if (name !== "t3_list_requests" || !draft || !Array.isArray(mock.drafts)) return mock;
  return { ...mock, drafts: mock.drafts.map((one) => ({ ...one, revision: 2, ...draft })) };
}
