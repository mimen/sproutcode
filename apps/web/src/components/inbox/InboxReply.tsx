import type { sendName } from "@t3tools/client-runtime/state/fork-answers";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ArrowRightIcon, ArrowUpIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import type { DraftId } from "../../composerDraftStore";
import { ComposerBanner } from "../chat/ComposerBanner";
import { ComposerSurface, composerMainSurfaceClassName } from "../chat/ComposerSurface";
import { ForkInboxComposer } from "../chat/ForkInboxComposer";
import { clearsPick, PickTags, type PickTagsProps } from "../chat/ForkPickTags";

/** The reply box: in the same place on every entry, naming the bot it reaches. */
export function InboxReply(props: {
  threadRef: ScopedThreadRef;
  draftId: DraftId;
  bot: string;
  value: string;
  onChange: (value: string) => void;
  /** Whether there is something to send: words or files. */
  ready: boolean;
  disabled: boolean;
  onSend: () => void;
  /** Stops the bot, while it works on this and there is nothing to send. */
  onStop?: (() => void) | undefined;
  autoFocus?: boolean;
  /** In place of "Reply to". */
  placeholder?: string | undefined;
  /** Set where the box answers one of several questions. */
  group?:
    | {
        readonly slot: string;
        /** Names the box, which a placeholder alone does not do. */
        readonly label: string;
        /** The arrow goes to another question rather than out. */
        readonly hasNext: boolean;
        readonly onStep: (by: 1 | -1) => boolean;
      }
    | undefined;
  /** What can be done without words, on top of the box. */
  choices?: ReactNode;
  /** The answer that goes out with the words, and whether it needs some. */
  pick?:
    | (Omit<PickTagsProps, "disabled"> & {
        readonly asks: boolean;
        /** What the arrow then does. */
        readonly action?: ReturnType<typeof sendName>;
      })
    | undefined;
  /** It takes one of the choices and no words. */
  choicesOnly?: boolean;
}) {
  const gt = useGT();
  const formRef = useRef<HTMLFormElement>(null);
  const { ready, onSend, group } = props;
  const Arrow = group?.hasNext ? ArrowRightIcon : ArrowUpIcon;
  const label = gt`Reply to ${{ bot: props.bot }}`;
  const send = () => {
    if (ready && !props.disabled) onSend();
  };
  const asks = props.pick?.asks === true;
  const asked = useRef(asks);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the cursor goes to the box once an answer that needs words is picked, which a key or the card can do
  useEffect(() => {
    if (asks && !asked.current)
      formRef.current
        ?.querySelector<HTMLElement>('[data-testid="composer-editor"], [data-fork-words] button')
        ?.focus();
    asked.current = asks;
  }, [asks]);
  const pick = props.pick && { ...props.pick, disabled: props.disabled };
  const action = group?.hasNext ? null : props.pick?.action;
  return (
    <ComposerSurface.Shell onKeyDown={(event) => pick && clearsPick(event, pick, props.value)}>
      <ComposerSurface.Host>
        {props.choices && (
          <ComposerBanner.Attachment>
            <ComposerBanner.Root>{props.choices}</ComposerBanner.Root>
          </ComposerBanner.Attachment>
        )}
        <form
          ref={formRef}
          data-chat-composer-form="true"
          data-chat-composer-main-surface="true"
          className={composerMainSurfaceClassName("flex flex-col")}
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <div
            data-fork-named={action ? "" : undefined}
            // Too narrow for both, the words get the width, and the paperclip and the arrow a row.
            className="group/reply relative flex items-end gap-1 py-1.5 pe-2 data-fork-named:@max-md/composer-surface:pe-0"
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-start">
              {pick && pick.tags.length > 0 && (asks || props.value.trim() !== "") && (
                <span className="flex max-w-full min-w-0 flex-wrap gap-1.5 ps-2 pt-1.25">
                  <PickTags {...pick} />
                </span>
              )}
              <div data-fork-words className="min-w-48 flex-1">
                <ForkInboxComposer
                  compact={false}
                  draftId={props.draftId}
                  environmentId={props.threadRef.environmentId}
                  threadId={props.threadRef.threadId}
                  ariaLabel={group?.label ?? label}
                  slot={group?.slot}
                  onStep={group?.onStep}
                  placeholder={asks ? gt`Add the details` : (props.placeholder ?? label)}
                  disabled={props.disabled || props.choicesOnly === true}
                  value={props.value}
                  onChange={props.onChange}
                  composerFormRef={formRef}
                  onSubmit={send}
                  autoFocus={props.autoFocus === true}
                />
              </div>
            </div>
            {props.onStop && !ready ? (
              <button
                type="button"
                aria-label={gt`Stop ${{ bot: props.bot }}`}
                disabled={props.disabled}
                onClick={props.onStop}
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-destructive/90 text-white shadow-xs shadow-destructive/24 inset-shadow-control-highlight outline-none hover:bg-destructive focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-64"
              >
                <span aria-hidden className="size-2.5 rounded-xs bg-current" />
              </button>
            ) : (
              <button
                type="submit"
                aria-label={group?.hasNext ? gt`Next question` : (action?.spoken ?? gt`Send reply`)}
                // Pressed with the pointer, it leaves the caret for the answer to the next question.
                onPointerDown={group && ((event) => event.preventDefault())}
                disabled={!ready || props.disabled}
                className="flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-message-action text-sm font-medium text-message-action-foreground outline-none has-[span]:px-3 group-data-fork-named/reply:@max-md/composer-surface:absolute group-data-fork-named/reply:@max-md/composer-surface:end-2 group-data-fork-named/reply:@max-md/composer-surface:bottom-1.5 hover:bg-message-action-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:bg-muted disabled:text-muted-foreground"
              >
                {action && <span dir="auto">{action.name}</span>}
                <Arrow aria-hidden className="size-4" />
              </button>
            )}
          </div>
        </form>
      </ComposerSurface.Host>
    </ComposerSurface.Shell>
  );
}
