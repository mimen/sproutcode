import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";
import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, use, useId } from "react";
import { create } from "zustand";
import { cn } from "../../lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { useThreadCwd } from "../inbox/useThreadCwd";
import { useForkInputColor } from "./forkInputColor";
import { ForkShownFrom } from "./ForkShownFrom";
import { findRevealRef } from "./markdownFindContext";
import { TimelineRowCtx } from "./timelineRowContext";
import { ForkQuestionsContext } from "./useForkQuestions";

/** Kept apart from the rows, which leave the page when they scroll away. */
const useOpenLines = create<Readonly<Record<string, boolean>>>(() => ({}));

/** What a request is in the chat, whatever it asks for, open or over. */
export const REQUEST_LINE = "max-w-[36rem] rounded-xl border border-border/70";

/** An open request where it was asked. All of it is on the composer, where a click opens it. */
export function ForkOpenLine({
  children,
  status,
  isUrgent,
  isOnComposer,
  onOpen,
  after,
  ...props
}: {
  /** What it is, cut off where there is no room. */
  children: ReactNode;
  status: string;
  isUrgent?: boolean;
  isOnComposer: boolean;
  /** Left out while nothing can be done with it. */
  onOpen: (() => void) | undefined;
  after?: ReactNode;
  "data-fork-request"?: string;
  "data-v2-item-type"?: string;
}) {
  const tone = useForkInputColor();
  const line = (
    <>
      {children}
      <span
        className={cn(
          "flex shrink-0 items-center gap-1 ps-1 tabular-nums",
          isUrgent ? "text-destructive-foreground" : isOnComposer ? tone : "text-muted-foreground",
        )}
      >
        {status}
        {onOpen && <ChevronRightIcon aria-hidden className="size-3.5 rtl:rotate-180" />}
      </span>
    </>
  );
  const className =
    "flex min-h-11 w-full min-w-0 items-center gap-2 py-2 ps-2.5 pe-3 text-start text-sm";
  return (
    <section
      {...props}
      data-active={isOnComposer || undefined}
      className={cn("@container/draft flex items-center", REQUEST_LINE)}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            className,
            "cursor-pointer rounded-xl outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          )}
        >
          {line}
        </button>
      ) : (
        <div className={className}>{line}</div>
      )}
      {after}
    </section>
  );
}

/** A request nobody has to act on any more: one line, which opens to what it was about. */
export function ForkRequestLine({
  id,
  icon,
  title,
  status,
  outcome,
  question,
  sentTo,
  whenOpen,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  /** What became of it, for a screen reader when `outcome` is what the user said. */
  status: string;
  outcome: string;
  question: OrchestrationV2UserInputQuestion;
  /** The other thread that asked, which has the answer. */
  sentTo?: ScopedThreadRef | undefined;
  /** What costs a request to draw, so a closed line leaves it out. */
  whenOpen?: ReactNode;
  children?: ReactNode;
}) {
  const bodyId = useId();
  const { onToggleWorkEntry } = use(TimelineRowCtx);
  const isOpen = useOpenLines((all) => all[id] === true);
  return (
    <div className={REQUEST_LINE}>
      <div className="flex min-w-0 items-center gap-2 pe-2">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={bodyId}
          aria-label={[status, title, outcome === status ? "" : outcome].filter(Boolean).join(". ")}
          onClick={() => {
            onToggleWorkEntry(id);
            useOpenLines.setState({ [id]: !isOpen });
          }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl py-2 ps-2.5 pe-1 text-start text-sm text-muted-foreground outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="shrink-0 [&>svg]:size-4">{icon}</span>
          <span
            dir="auto"
            data-thread-find-text="true"
            className="min-w-0 truncate font-medium text-foreground"
          >
            {title}
          </span>
          <span dir="auto" className="ms-auto min-w-0 shrink-4 truncate">
            {outcome}
          </span>
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0", isOpen ? "rotate-90" : "rtl:rotate-180")}
          />
        </button>
        {sentTo && <ForkShownFrom sent threadRef={sentTo} />}
      </div>
      <div
        id={bodyId}
        ref={findRevealRef(() => useOpenLines.setState({ [id]: true }))}
        hidden={!isOpen}
        className="flex flex-col gap-2 ps-8.5 pe-3 pt-1 pb-3 text-sm"
      >
        {question.question !== title && (
          <p dir="auto" data-thread-find-text="true" className="font-medium wrap-anywhere">
            {question.question}
          </p>
        )}
        <ForkRequestProse text={question.forkContext} from={sentTo} />
        {isOpen && whenOpen}
        {children}
      </div>
    </div>
  );
}

/** What a request in the chat is about. */
export function ForkRequestProse({
  text,
  from,
}: {
  text: string | undefined;
  /** The other thread that wrote it, whose files it names. */
  from?: ScopedThreadRef | undefined;
}) {
  const hereCwd = use(ForkQuestionsContext)?.cwd;
  const fromCwd = useThreadCwd(from ?? null);
  const { threadRef, workspaceRoot } = use(TimelineRowCtx);
  if (!text) return null;
  return (
    <div data-thread-find-text="true" className="wrap-anywhere">
      <ChatMarkdown
        text={text}
        cwd={from ? fromCwd : (hereCwd ?? workspaceRoot)}
        threadRef={from ?? threadRef ?? undefined}
        lineBreaks
        className="tabular-nums"
      />
    </div>
  );
}
