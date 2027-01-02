// fork: questions-button and one-shot, the composer controls web has beside its editor.
import { useAtomValue } from "@effect/atom-react";
import { forkQuestionsPrompt, forkSqueezePrompt } from "@t3tools/client-runtime/state/fork-bots";
import type { OrchestrationMessageContext } from "@t3tools/contracts/composerContext";
import { withOneShotContext } from "@t3tools/shared/forkOneShot";
import { useGT } from "gt-react-native";
import * as Atom from "effect/reactivity/Atom";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { ComposerInlineControl } from "../../components/ComposerToolbar";
import { SymbolView } from "../../components/ui/AppSymbol";
import { useAndroidControlSizing } from "../../components/ui/useAndroidControlSizing";
import { appAtomRegistry } from "../../state/atom-registry";
import { setComposerDraftText } from "../../state/use-composer-drafts";
import type { ComposerSendPresentation } from "./composerSendPresentation";

export function ForkQuestionsButton(props: {
  /** The way to what the thread asks. It stays beside a draft, and one row has no room for more. */
  readonly asks: ReactNode;
  readonly isHidden: boolean;
  readonly showSqueeze: boolean;
  readonly botId: string | null | undefined;
  readonly draftKey: string;
  readonly size: "regular" | "large";
  readonly disabled: boolean;
  readonly send: () => void;
}) {
  const gt = useGT();
  const isHidden = props.isHidden || props.asks != null;
  const { scale } = useAndroidControlSizing();
  const shortcut = (command: string, squeeze: boolean) => (
    <Pressable
      accessibilityLabel={
        squeeze
          ? gt`Find what’s still worth pursuing (${{ command }})`
          : props.botId
            ? gt`Start a session with this bot (${{ command }})`
            : gt`Work through my questions (${{ command }})`
      }
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled }}
      className="size-[44px] shrink-0 items-center justify-center rounded-full active:opacity-70"
      style={{ opacity: props.disabled ? 0.5 : 1 }}
      disabled={props.disabled}
      onPress={() => {
        setComposerDraftText(props.draftKey, command);
        props.send();
      }}
    >
      <SymbolView
        name={
          squeeze ? "drop" : props.botId ? "bubble.left.and.bubble.right" : "questionmark.bubble"
        }
        size={Math.round((props.size === "large" ? 22 : 18) * scale)}
        tintColorClassName="accent-icon"
        type="monochrome"
      />
    </Pressable>
  );
  return (
    <>
      {props.asks}
      {isHidden ? null : shortcut(forkQuestionsPrompt(props.botId), false)}
      {props.showSqueeze && !isHidden ? shortcut(forkSqueezePrompt, true) : null}
    </>
  );
}

// A new-thread draft key is reused by the next draft, so sending consumes the toggle.
const oneShotDraftKeysAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(Atom.keepAlive);

function setOneShot(draftKey: string, on: boolean) {
  const next = new Set(appAtomRegistry.get(oneShotDraftKeysAtom));
  if (on) next.add(draftKey);
  else next.delete(draftKey);
  appAtomRegistry.set(oneShotDraftKeysAtom, next);
}

/** Adds the one-shot record to a new thread's first message when its draft had the toggle on. */
export function takeDraftOneShot<T extends { readonly context?: OrchestrationMessageContext }>(
  draftKey: string,
  message: T,
): T {
  if (!appAtomRegistry.get(oneShotDraftKeysAtom).has(draftKey)) return message;
  setOneShot(draftKey, false);
  return { ...message, context: withOneShotContext(message.context) };
}

export function ForkOneShotToggle(props: {
  readonly draftKey: string | null;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const { draftKey } = props;
  const on = useAtomValue(oneShotDraftKeysAtom, (keys) => draftKey !== null && keys.has(draftKey));
  if (draftKey === null) return null;
  return (
    <View className="flex-row px-2">
      <ComposerInlineControl
        icon={on ? "checkmark.circle.fill" : "checkmark.circle"}
        label={gt({ context: "composer toggle" })`One-shot`}
        accessibilityHint={gt`Settle this thread when the agent finishes. The agent is told no follow-ups will come.`}
        selected={on}
        showChevron={false}
        disabled={props.disabled}
        onPress={() => setOneShot(draftKey, !on)}
      />
    </View>
  );
}

/** fork: inbox. What the thread asks, on its composer. */
export interface ForkAsks {
  /** The open one, over the editor. */
  readonly card: ReactNode;
  /** The way to all of them. */
  readonly button: ReactNode;
  /** The editor's row makes room for a field of the card, and keeps what it holds. */
  readonly isRowFolded: boolean;
}
export const forkRowStyle = (asks: ForkAsks | undefined) =>
  asks?.isRowFolded ? ({ display: "none" } as const) : undefined;

/** fork: inbox. The draft is an answer to a question instead of a message. */
export interface ForkReply {
  readonly settingsDraftKey: string | undefined;
  readonly ready: boolean;
  readonly bar: ReactNode;
  readonly send: () => Promise<void>;
  /** Leaves the bot on the model it runs on. */
  readonly hidesModel?: boolean;
  /** Goes on to another question instead of sending, under this name. */
  readonly next?: string | undefined;
}

/** fork: inbox. The arrow points on while another question follows. */
export const forkSendAs = (reply: ForkReply | undefined) =>
  reply?.next === undefined
    ? {}
    : {
        accessibilityLabel: reply.next,
        presentation: {
          label: reply.next,
          icon: "arrow.right",
          action: null,
          alternate: null,
          offersFollowUpChoice: false,
        } satisfies ComposerSendPresentation,
      };

/** fork: inbox. Sends the composer's draft as the answer to the question it is attached to. */
export async function sendForkReply(
  reply: ForkReply,
  editor: { readonly flushPendingInput: () => Promise<boolean> } | null,
): Promise<void> {
  if (await editor?.flushPendingInput()) await reply.send();
}
