# Secrets

Keep credentials in 1Password instead of storing raw values in T3 Code, and let agents request one-off secrets in a private card instead of chat history.

> Note: **Settings → Secrets** is in preview and may not appear in every build. In-thread secret request cards from agents work everywhere.

## Connect 1Password

Install and sign in to the [1Password CLI](https://developer.1password.com/docs/cli/) (`op`) on the **T3 Code server machine**. On headless or remote servers, use a [1Password service account](./secrets-1password-service-account.md) or [1Password Connect](./secrets-1password-connect.md) so `op` doesn't wait for desktop approval.

1. Open **Settings → Secrets → Add provider** (configured per environment).
2. Enter a name and the 1Password account shorthand, sign-in address (without `https://`), or ID from `op account list`.

## Use secret references

Credential fields in Settings (provider env vars, source control tokens, usage keys, device host tokens) include a source picker: choose **Value** for a literal value or select your 1Password provider and paste a reference like `op://vault/item/field`.

- Click the check button to verify a reference immediately.
- T3 Code reads secrets on demand (e.g. when starting a provider). If 1Password is locked, unlock it on the server and click **Refresh** in **Settings → Providers**.
- Removing a secret provider clears fields referencing it in T3 Code without touching 1Password.

## When an agent needs access

When an agent needs something only you can give, it posts a private card in the thread and the Inbox (web, desktop, and mobile). It can ask for a password, key or code, or for a press: a sign-in, an approval on your phone, an unlock, a Mac permission or a captcha.

- Fill it in or press its button, or choose **Decline**. A six-digit code is sent on the last digit.
- **Save in** says where the agent should keep a value. **Nowhere, use it once** is always one of the choices. The agent does the saving, with the access it has.
- **It's in 1Password** tells the agent to look there instead.
- The card stays open while the agent works, and shows what it is doing. If something fails or a sign-in has another step, the same card changes. If the agent stops without a result, you can press it again. If it already had your value, the card closes as **Sent, not confirmed** instead of asking for it again. **Try again** opens it.
- A prompt that runs out, such as one on your phone, starts only after you press.
- There is no time limit on the card itself. It stays through other messages and a server restart, until the agent is done, you decline it, or you archive the thread. Snooze it to deal with it later.
- Values never appear in conversation history. A T3 tool gets the value without the agent seeing it. For shell commands it is written to a private temporary file that the agent's commands can read for about 24 hours.

## When you paste API keys

On web and desktop, paste one key per line, on its own or as `NAME=value`. Recognized keys appear as chips. Other lines stay in the draft, so check them before sending. Detection covers common key formats, including OpenRouter, Anthropic, OpenAI and GitHub. It can miss unfamiliar formats and keys embedded in prose. Public variables such as `VITE_*` are skipped. Older servers paste everything as text.

- Select a chip to check the value, rename it or remove it. If two keys have the same name, rename one or choose **Replace existing** on the duplicate.
- Choose **Secure key** or **Secure all** to save each key in a private file on the server. The agent can read the files for about 24 hours. Review your message before sending. It includes the names and file references. To switch machines, remove those references from the draft and secure the keys again on the new machine.
- **Paste as is** puts the full key in your draft after confirmation. **Ctrl+Shift+V** (**Cmd+Shift+V** on macOS) skips detection entirely.
- If the agent is asking for a secret, pasting a single key fills an empty hidden field on that request. You still choose whether to save it.
- If a question requires a minimum number of selections, pasted keys stay in your thread draft. Review them after you answer the question.
