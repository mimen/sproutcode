// fork: agent-messages. The exchange with one agent, as one chat over the thread it is from.
import type { ForkAgentMessage } from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { use, useEffect, useLayoutEffect, useRef } from "react";

import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { useStableCallback } from "../../hooks/useStableCallback";
import { isElementOfAnyWindow } from "../../lib/ownerWindow";
import { cn } from "../../lib/utils";
import { useQuietThreadShellSelector } from "../../state/entities";
import { Button } from "../ui/button";
import { ESCAPE_LAYER_SELECTOR, TYPE_TO_FOCUS_EDITABLE_SELECTOR } from "./composerFocusRedirect";
import { ForkAgentIcon, useForkAgentName } from "./ForkAgentIdentity";
import {
  ForkAgentText,
  type ForkAgentTextContext,
  ForkAgentTime,
  ForkNotDelivered,
} from "./ForkAgentMessageRows";
import { showInChat } from "./forkChatPlace";
import type { MessagesTimelineHistoryControls } from "./MessagesTimeline";
import { ThreadFindTimelineContext } from "./ThreadFindProvider";

const selectTitle = (shell: { readonly title: string } | null) => shell?.title ?? null;
const END_PX = 40;

export function ForkAgentConversation({
  threadRef,
  messages,
  openedFrom,
  leave,
  history,
  context,
}: {
  readonly threadRef: ScopedThreadRef;
  /** Both sides of it, oldest first, and at least one. */
  readonly messages: ReadonlyArray<ForkAgentMessage>;
  /** The message to start at. */
  readonly openedFrom: string;
  readonly leave: () => void;
  readonly history: MessagesTimelineHistoryControls | undefined;
  readonly context: ForkAgentTextContext;
}) {
  const gt = useGT();
  const layerRef = useRef<HTMLDivElement>(null);
  const { peer } = messages.at(-1)!;
  const peerName = useForkAgentName(peer, threadRef.environmentId);
  const ownTitle =
    useQuietThreadShellSelector(threadRef, selectTitle) ??
    gt({ context: "sender of a message from another agent" })`Agent`;

  // Find searches the thread itself, which is below this.
  const isFinding = use(ThreadFindTimelineContext)?.findOpen === true;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes an entry of the browser's history once find needs the thread below
  useEffect(() => {
    if (isFinding) leave();
  }, [isFinding, leave]);

  // The thread stays mounted below, so going back does not move it. Nothing in it can be used.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- upstream's composer and timeline are siblings that this layer covers, and only the DOM reaches them
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const area = layer?.parentElement;
    if (!layer || !area) return;
    layer.focus({ preventScroll: true });
    const composer = area.parentElement?.querySelector(":scope > [data-chat-composer-overlay]");
    const covered = [...area.children, ...(composer ? [composer] : [])].filter(
      (element) => element !== layer && !element.hasAttribute("inert"),
    );
    for (const element of covered) element.setAttribute("inert", "");
    return () => {
      for (const element of covered) element.removeAttribute("inert");
    };
  }, []);

  const onEscape = useStableCallback((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    const target = isElementOfAnyWindow(event.target) ? event.target : null;
    if (
      isCommandPaletteOpen(window) ||
      document.querySelector(ESCAPE_LAYER_SELECTOR) ||
      target?.closest(`${TYPE_TO_FOCUS_EDITABLE_SELECTOR}, [data-side-chat-pane]`)
    )
      return;
    // Or the same key would stop the thread's agent.
    event.preventDefault();
    leave();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Escape closes this wherever focus is, before the window's own listener stops the agent with it
  useEffect(() => {
    document.addEventListener("keydown", onEscape);
    return () => document.removeEventListener("keydown", onEscape);
  }, [onEscape]);

  const first = messages[0]!.itemId;
  const last = messages.at(-1)!.itemId;
  const placedRef = useRef({ first, last, height: 0, isAtEnd: false });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- where the scroller belongs depends on the laid-out messages: at the one it was opened from, then where the reader is
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const placed = placedRef.current;
    if (!layer) return;
    if (placed.height === 0)
      layer
        .querySelector(`[data-fork-conversation-message="${CSS.escape(openedFrom)}"]`)
        ?.scrollIntoView({ block: "center" });
    else if (placed.first !== first) layer.scrollTop += layer.scrollHeight - placed.height;
    else if (placed.last !== last && placed.isAtEnd) layer.scrollTop = layer.scrollHeight;
    placed.first = first;
    placed.last = last;
    placed.height = layer.scrollHeight;
  }, [first, last, openedFrom]);

  return (
    <div
      ref={layerRef}
      role="region"
      aria-label={gt`Messages with ${{ agent: peerName }}`}
      tabIndex={-1}
      data-fork-agent-conversation
      onScroll={({ currentTarget: layer }) => {
        placedRef.current.height = layer.scrollHeight;
        placedRef.current.isAtEnd =
          layer.scrollHeight - layer.scrollTop - layer.clientHeight < END_PX;
      }}
      className="messages-timeline-scroll scrollbar-gutter-both absolute inset-0 z-30 overflow-y-auto overscroll-y-contain bg-background outline-none"
    >
      {/* Typing and pasting go to the composer, which is not here. */}
      <span hidden data-chat-column-maximized-away="true" />
      <div className="messages-timeline-row-frame">
        <ol className="chat-content-lane flex list-none flex-col pt-4 pb-8">
          {history?.hasMoreHistory ? (
            <li className="flex justify-center pb-4">
              <Button
                size="xs"
                variant="ghost-muted"
                disabled={history.loading}
                onClick={() => history.onLoadEarlier()}
              >
                {history.loading ? <T>Loading earlier turns…</T> : <T>Load earlier turns</T>}
              </Button>
            </li>
          ) : null}
          {messages.map((message, index) => {
            const isSent = message.direction === "out";
            const continues = messages[index - 1]?.direction === message.direction;
            return (
              <li
                key={message.itemId}
                data-fork-conversation-message={message.itemId}
                className={cn(
                  "flex w-[88%] flex-col",
                  isSent && "self-end",
                  continues ? "mt-2" : "mt-6 first:mt-0",
                )}
              >
                {continues ? null : (
                  <span className="flex min-w-0 items-center gap-1.5 px-1 pb-1.5 text-sm font-medium">
                    <ForkAgentIcon threadRef={isSent ? threadRef : peer.ref} />
                    <span className="truncate">{isSent ? ownTitle : peerName}</span>
                  </span>
                )}
                <div
                  className={cn(
                    "rounded-xl border border-foreground/18 px-3.5 pt-2.5 pb-3",
                    isSent && "bg-foreground/2 dark:bg-foreground/5",
                  )}
                >
                  <div className="flex items-center gap-3 pb-1">
                    <ForkAgentTime at={message.at} timestampFormat={context.timestampFormat} />
                    {message.failed ? <ForkNotDelivered /> : null}
                    <button
                      type="button"
                      onClick={() => {
                        showInChat(threadRef, String(message.itemId));
                        leave();
                      }}
                      className="ms-auto shrink-0 cursor-pointer rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <T>Show in thread</T>
                    </button>
                  </div>
                  <ForkAgentText
                    message={message}
                    attachments={message.attachments}
                    height={220}
                    context={context}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
