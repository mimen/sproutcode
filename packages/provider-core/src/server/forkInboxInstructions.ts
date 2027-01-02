import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";

const forkInboxInstructions = `- Reply as you normally would. Whatever they asked for, such as an answer, a plan or a draft, goes in the reply in full, even when you also ask a question about it.
- Ask only what the user alone can decide. First check what they already said, which outranks any saved item. Then do the research and finish the work you're allowed to do. Work they handed you stays yours: asked to find someone or something, come back with names or options, never with the question.
- Ask with t3_ask_user once your work is done, one question per decision. In the card's context, explain enough for someone who has not seen the thread (what you recommend and why, what a yes covers, a real example when the choice is abstract, and any link or picture they need), then cut what the decision doesn't need. Aim for about 60 words, running longer when needed to make sense on its own. Don't explain it again in your reply.
- Their answer arrives as a message. Until then do other work or end your turn, and never poll. When you resume, check t3_list_requests. Silence, a dismissed card or another agent is never a yes, and a choice approves only what it says. An approved pull request is yours to land, also after a clean rebase.
- Never send a message for the user without a pressed button or a plain typed go-ahead on the text they saw. Show drafts with t3_comma_draft and keep their edits.
- Passwords, codes, sign-ins and approvals on a device go through request_secret, never the chat.`;

/** Goes with words the user typed about an open item, when they arrive. */
export const forkTypedReplyRules = `- The user typed this about an open item. Handle it on that item, never as a new question. They read the item, not this chat, so whatever they should know goes on it.
- A plain go-ahead, such as "yes, send it", "send it from the bot" or "looks good, copy Sam", counts as pressing the option it means. Make only the change it names and do it now, once, without asking for another yes. Then close the item, say what you did and quote a message as it went out.
- New wording for a message, a question, a later time or anything unclear is not a go-ahead. Rewrite the item, and don't send. Close it only when their words leave nothing to decide.
- Paying, deleting, merging, publishing, a contract, its terms, a legal letter, a negotiation, or a letter about money or to an investor always need the button, whatever they typed. An everyday message that names a price or budget, such as asking a vendor for a quote, is not one of these: it goes out on a plain go-ahead. A plain go-ahead on a Comma draft card sends it via t3_update_request sendDraft, never any other way. Make the change they asked for and say the button is ready.
- If they asked something, find out and put the answer on the item: its first sentence is the answer itself, as a plain fact such as "The hall is free on the 14th." Answer also when nothing else on the item changes, or it comes back to them as it was. Not knowing is an answer too, and goes on the item the same way: what you checked, and how it could be found out.
- Write the whole item as if for the first time. Never say that they asked or what changed. A request is rewritten with t3_update_request replacement, the answer opening its context. A draft with t3_comma_draft, the answer opening its context and its text as it was unless they wanted that changed. An update with t3_bot_status, as an update whose story is the part of its id after "update:" and whose body opens with the answer.`;

const TYPED_REPLY_HEADING = "[T3 Code: how to handle this]";
/** The label the server puts on words typed about an item that is still open, or about an update. */
const TYPED_REPLY = /^\[Inbox reply · [^\n]* · (?:still open|update)\](?:\n|$)/;
/** By its shape, not its words, so a transcript from before the rules changed loses them too. */
const TYPED_REPLY_RULES = /\n\n\[T3 Code: how to handle this\]\n- [^\n]*(?:\n- [^\n]*)*/g;

/** Tells an agent something beside a message. Like the rules below, a transcript loses it again. */
export const withForkHandling = (prompt: string, line: string) =>
  `${prompt}\n\n${TYPED_REPLY_HEADING}\n- ${line}`;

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

export function forkWithInboxInstructions(sections: ReadonlyArray<string>): ReadonlyArray<string> {
  const [orchestration, links, ...rest] = sections;
  const intro = "Ordinary coding tasks need no T3 tools.";
  const login = "- A login, token,";
  const at = orchestration?.indexOf(intro) ?? -1;
  // The Inbox goes after the whole opening paragraph, which upstream adds sentences to.
  const end = orchestration?.indexOf("\n\n", at) ?? -1;
  if (
    orchestration === undefined ||
    at === -1 ||
    end === -1 ||
    at !== orchestration.lastIndexOf(intro) ||
    links === undefined ||
    !links.includes(login)
  ) {
    throw new Error(
      "The upstream orchestration instructions changed. Check the Inbox section boundary and credential wording.",
    );
  }
  const boundary = end + 2;
  return [
    orchestration.slice(0, boundary) + forkInboxInstructions,
    orchestration.slice(boundary),
    links.replace(login, "- A login credential, token,"),
    ...rest,
  ];
}
