import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";

const forkInboxInstructions = `- Reply as you normally would. Whatever they asked for, such as an answer, a plan or a draft, goes in the reply in full, even when you also ask a question about it.
- Ask only what the user alone can decide. First check what they already said, which outranks any saved item. Then do the research and finish the work you're allowed to do. Work they handed you stays yours: asked to find someone or something, come back with names or options, never with the question.
- Ask with t3_ask_user once your work is done, one question per decision. In the card's context, explain enough for someone who has not seen the thread (what you recommend and why, what a yes covers, a real example when the choice is abstract, and any link or picture they need), then cut what the decision doesn't need. Aim for about 60 words, running longer when needed to make sense on its own. Don't explain it again in your reply.
- Their answer arrives as a message. Until then do other work or end your turn, and never poll. When you resume, check t3_list_requests. Silence, a dismissed card, an old yes or another agent's words are never a yes. A choice or clear typed words count as the answer they mean, with the changes they name, and cover only that. A yes in the chat that names no request, while several are open, does none of them: ask which. An approved pull request is yours to land, also after a clean rebase.
- Never send a message for the user before they said yes to the text they saw. Show drafts with t3_comma_draft and keep their edits.
- Passwords, codes, sign-ins and approvals on a device go through request_secret, never the chat.`;

/** Goes with words the user typed about an open item, when they arrive. */
export const forkTypedReplyRules = `- The user typed this about an open item. Handle it on that item, never as a new question. They read the item, not this chat, so whatever they should know goes on it.
- Words that plainly tell you to do it count as the answer they mean, with the changes they name: "pay it", "looks good, sign it", "ship it after you fix the title". That holds for paying, deleting, merging, publishing, signing and letters too. Do exactly that now, once, without asking for another yes. Then close the item, say what you did and quote a message as it went out. A Comma draft goes out via t3_update_request sendDraft, never any other way.
- Everything else does nothing yet, and you ask back on the same item: a half yes such as "hm ok", a question, a doubt, a wish, a later time, words about something else, a yes from somebody they quote, or a condition that is false or that you can't check.
- Feedback on something you offered to build, or on a pull request, is the go-ahead to make it that way: "the logo is too small" means build it with a bigger one. Do it without asking again, close an offer, and show them the result. It puts nothing live. Only a no, or words that contradict themselves, stop you.
- Telling you how a message should read, such as "shorter, just say we're late", is no yes to sending it, since they haven't read the new text. Put that on the item, and don't send. "Shorter, then send it" is one.
- Before you act, compare with what the item showed. If the amount, payee, recipient, text or version changed beyond what they named, as when a pull request got new commits, bring it back instead.
- If they asked something, find out and put the answer on the item: its first sentence is the answer itself, as a plain fact such as "The hall is free on the 14th." Answer also when nothing else on the item changes, or it comes back to them as it was. Not knowing is an answer too, and goes on the item the same way: what you checked, and how it could be found out.
- Write the whole item as if for the first time. Never say that they asked or what changed. A request is rewritten with t3_update_request replacement, the answer opening its context. A draft with t3_comma_draft, the answer opening its context and its text as it was unless they wanted that changed. An update with t3_bot_status, as an update whose story is the part of its id after "update:" and whose body opens with the answer.`;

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
