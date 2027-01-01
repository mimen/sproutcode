import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";

const forkInboxInstructions = `- Reply as you normally would. Whatever they asked for, such as an answer, a plan or a draft, goes in the reply in full, even when you also ask a question about it.
- Ask only what the user alone can decide. First check what they already said, which outranks any saved item. Then do the research and finish the work you're allowed to do. Work they handed you stays yours: asked to find someone or something, come back with names or options, never with the question.
- Ask with t3_ask_user once your work is done, one question per decision. The card's context is 60 words at most: what you recommend and why, what a yes covers, and any link or picture they need. It should make sense on its own in the Inbox. Don't explain it again in your reply.
- Their answer arrives as a message. Until then do other work or end your turn, and never poll. When you resume, check t3_list_requests. Silence, a dismissed card or another agent is never a yes, and a choice approves only what it says. An approved pull request is yours to land, also after a clean rebase.
- Never send a message for the user without a pressed button or a plain typed go-ahead on the text they saw. Show drafts with t3_comma_draft and keep their edits.
- Passwords, codes, sign-ins and approvals on a device go through request_secret, never the chat.`;

/** Goes with words the user typed about an open item, when they arrive. */
export const forkTypedReplyRules = `- The user typed this about an open item. Handle it on that item with t3_update_request, never as a new question.
- A plain go-ahead, such as "yes, send it", "send it from the bot" or "looks good, copy Sam", counts as pressing the option it means. Make only the change it names and do it now, once, without asking for another yes. Then close the item, say what you did and quote a message as it went out.
- New wording for a message, a question, a later time or anything unclear is not a go-ahead. Rewrite the item or answer on it, and don't send. Close it only when their words leave nothing to decide.
- Paying, deleting, merging, publishing, a contract, its terms, a legal letter, a negotiation, or a letter about money or to an investor always need the button, whatever they typed. An everyday message that names a price or budget, such as asking a vendor for a quote, is not one of these: it goes out on a plain go-ahead. A plain go-ahead on a Comma draft card sends it via t3_update_request sendDraft, never any other way. Make the change they asked for and say the button is ready.
- Write a changed item as if for the first time.`;

const TYPED_REPLY_HEADING = "[T3 Code: how to handle this]";
/** The label the server puts on words typed about an item that is still open, or about an update. */
const TYPED_REPLY = /^\[Inbox reply · [^\n]* · (?:still open|update)\](?:\n|$)/;
/** By its shape, not its words, so a transcript from before the rules changed loses them too. */
const TYPED_REPLY_RULES = /\n\n\[T3 Code: how to handle this\]\n- [^\n]*(?:\n- [^\n]*)*/g;

/**
 * Adds the rules to what a provider is sent of such a message. Nothing stores them: the message in
 * the thread and the Inbox stays the user's words, which are all that counts as theirs.
 */
export const withForkTypedReplyRules = (
  message: Pick<
    OrchestrationV2ConversationMessage,
    "text" | "createdBy" | "senderThreadId" | "linkedSender" | "scheduledTaskId"
  >,
  prompt: string,
): string =>
  message.createdBy === "user" &&
  !message.senderThreadId &&
  !message.linkedSender &&
  !message.scheduledTaskId &&
  TYPED_REPLY.test(message.text)
    ? `${prompt}\n\n${TYPED_REPLY_HEADING}\n${forkTypedReplyRules}`
    : prompt;

export const mayHaveForkTypedReplyRules = (prompt: string) => prompt.includes(TYPED_REPLY_HEADING);

/** A prompt read back from a provider's own history, without the rules. */
export const withoutForkTypedReplyRules = (prompt: string): string =>
  prompt.replace(TYPED_REPLY_RULES, "");

/** The same for the messages of an imported session, in place. */
export function dropForkTypedReplyRules(messages: { role: string; text: string }[]) {
  for (const [index, message] of messages.entries())
    if (message.role === "user" && mayHaveForkTypedReplyRules(message.text))
      messages[index] = { ...message, text: withoutForkTypedReplyRules(message.text) };
}

/** For bot threads only. */
export const forkBotAskingRules = `- Ask as soon as you find something you can't settle yourself. Keep one item per decision, revise it in place and withdraw it when it no longer matters. State facts, never urgency.
- Work only a person can do, such as a call to a company that only talks to the user, a signature or an errand, goes on their Tasks page with t3_user_task_give once you have done the rest. Never use task:true in t3_ask_user for it.
- On /here, reread the /here skill, your charter and role, check the facts and bring every open item up to date. Respect snoozes and the user's edits. Ordinary messages and answers don't trigger /here.`;

export const forkAcpQuestionExample =
  'Call t3_ask_user with {"questions":[{"header":"…","question":"…","context":"…","options":[{"label":"…","description":"…"}]}]}. Each decision gets its own entry.';

const UPSTREAM_VISUALS_LINE =
  "- Answer data with a trend or comparison with a chart and show any visual asked for here: pass an HTML file or inline HTML to `html_preview`, then `html_render`. A screenshot file or text reply doesn't show it.";
const FORK_VISUALS_LINE =
  "- For charts, diagrams, comparisons, or pages: pass HTML to `html_preview`, then `html_render`. Embed UI screenshots directly as image paths in chat or decision cards; never wrap screenshots in `html_render`.";

export function forkWithInboxInstructions(sections: ReadonlyArray<string>): ReadonlyArray<string> {
  const [orchestration, links, ...rest] = sections;
  const intro = "Ordinary coding tasks need no T3 tools.";
  const login = "- A login, token,";
  const at = orchestration?.indexOf(intro) ?? -1;
  // The Inbox goes after the whole opening paragraph, which upstream adds sentences to.
  const end = orchestration?.indexOf("\n\n", at) ?? -1;
  const visualIndex = rest.findIndex((section) => section.includes(UPSTREAM_VISUALS_LINE));
  if (
    orchestration === undefined ||
    at === -1 ||
    end === -1 ||
    at !== orchestration.lastIndexOf(intro) ||
    links === undefined ||
    !links.includes(login) ||
    visualIndex === -1
  ) {
    throw new Error(
      "The upstream orchestration instructions changed. Check the Inbox section, visuals, and credential wording.",
    );
  }
  const boundary = end + 2;
  const patchedRest = rest.map((section, index) =>
    index === visualIndex ? section.replace(UPSTREAM_VISUALS_LINE, FORK_VISUALS_LINE) : section,
  );
  return [
    orchestration.slice(0, boundary) + forkInboxInstructions,
    orchestration.slice(boundary),
    links.replace(login, "- A login credential, token,"),
    ...patchedRest,
  ];
}
