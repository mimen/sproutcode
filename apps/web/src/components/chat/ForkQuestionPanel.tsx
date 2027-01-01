import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import type { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import { BanIcon } from "lucide-react";
import {
  type ComponentProps,
  type ComponentType,
  createContext,
  type CSSProperties,
  type ReactNode,
  use,
  useLayoutEffect,
  useState,
} from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { markdownFieldsDirection, markdownProseDirection } from "~/textDirection";
import { derivePendingUserInputProgress } from "../../pendingUserInput";
import type { PendingUserInput } from "../../session-logic";
import ChatMarkdown from "../ChatMarkdown";
import { CollapsibleTrigger } from "../ui/collapsible";
import { Kbd } from "../ui/kbd";
import { ComposerBanner } from "./ComposerBanner";
import { ForkDecisionOption, ForkRequestContext, ForkRequestHeader } from "./ForkDecisionPrompt";

// Upstream's question panel draws these pieces under its own names. Each one looks here for the
// question it is part of, so the panel itself stays upstream's.

interface ForkQuestion {
  readonly prompt: PendingUserInput;
  readonly question: PendingUserInput["questions"][number];
  readonly threadRef: ScopedThreadRef;
  readonly responseDisabled: boolean;
  readonly onDismiss: (requestId: RuntimeRequestId) => void;
  /** A card in the conversation, sent by its own button. */
  readonly inline: boolean;
  /** The page around the card already shows the decision's context. */
  readonly readingContext: boolean;
  /** On the composer, under a heading of its own. */
  readonly bare: boolean;
  /** What the composer shows under the question itself. The Inbox page has it around the card. */
  readonly about: ReactNode;
  readonly phone: boolean;
}

const ForkQuestionContext = createContext<ForkQuestion | null>(null);

interface QuestionPanelProps {
  readonly pendingUserInputs: PendingUserInput[];
  readonly threadRef: ScopedThreadRef;
  readonly disabled?: boolean;
  readonly respondingRequestIds: RuntimeRequestId[];
  readonly answers: Record<string, PendingUserInputDraftAnswer>;
  readonly questionIndex: number;
  readonly onToggleOption: (questionId: string, optionValue: string) => boolean;
  readonly onDismiss: (requestId: RuntimeRequestId) => void;
}

export interface ForkQuestionPlace {
  readonly forkInline?: boolean | undefined;
  readonly forkReadingContext?: boolean | undefined;
  readonly forkBare?: boolean | undefined;
  readonly forkAbout?: ReactNode;
}

/** Upstream's panel, told which question it shows and where. */
export function ForkQuestionPanel<Props extends QuestionPanelProps>({
  panel: Panel,
  props,
}: {
  readonly panel: ComponentType<Props>;
  readonly props: Props & ForkQuestionPlace;
}) {
  const { forkInline = false, forkReadingContext = false, forkBare = false } = props;
  const phone = useMediaQuery("(max-width: 767px)");
  const prompt = props.pendingUserInputs[0];
  const question =
    prompt &&
    derivePendingUserInputProgress(prompt.questions, props.answers, props.questionIndex)
      .activeQuestion;
  if (!prompt || !question) return <Panel {...props} />;
  const { onToggleOption } = props;
  // Selecting and submitting are separate actions. The panel moves on only after a true, and after
  // the last question that would send the answers.
  const isLast = props.questionIndex >= prompt.questions.length - 1;
  const selectOnly = (questionId: string, optionValue: string) => {
    onToggleOption(questionId, optionValue);
    return false;
  };
  return (
    <ForkQuestionContext
      value={{
        prompt,
        question,
        threadRef: props.threadRef,
        responseDisabled:
          props.disabled === true ||
          props.respondingRequestIds.includes(prompt.requestId) ||
          prompt.responseCapability === "not_resumable",
        onDismiss: props.onDismiss,
        inline: forkInline,
        readingContext: forkReadingContext,
        bare: forkBare,
        about: props.forkAbout,
        phone,
      }}
    >
      <Panel
        {...props}
        onToggleOption={forkInline || (isLast && !forkBare) ? selectOnly : onToggleOption}
      />
    </ForkQuestionContext>
  );
}

const HeaderCollapsedContext = createContext(false);

/** The panel's heading. A question from the Inbox has its own, which does not fold the panel. */
function ForkQuestionTrigger({
  "data-pending-user-input-toggle": toggle,
  ...props
}: ComponentProps<typeof CollapsibleTrigger> & {
  readonly "data-pending-user-input-toggle": "collapsed" | "expanded";
}) {
  const fork = use(ForkQuestionContext);
  if (fork?.bare) return null;
  if (
    fork &&
    (fork.inline ||
      fork.question.forkRevision ||
      fork.prompt.requestId.startsWith("bot-task:") ||
      fork.prompt.requestId.startsWith("bot-item:"))
  )
    return (
      <ForkRequestHeader
        question={fork.question.question}
        prompt={fork.prompt}
        inline={fork.inline}
        threadRef={fork.threadRef}
        disabled={fork.responseDisabled}
        onDismiss={fork.onDismiss}
      />
    );
  return (
    <HeaderCollapsedContext value={toggle === "collapsed"}>
      <CollapsibleTrigger {...props} data-pending-user-input-toggle={toggle} />
    </HeaderCollapsedContext>
  );
}

const promptIsRightToLeft = ({ questions }: PendingUserInput) =>
  markdownFieldsDirection(
    questions.flatMap(({ header, question, options }) => [
      header,
      question,
      ...options.flatMap((option) => [option.label, option.description ?? ""]),
    ]),
  ) === "rtl";

/** With a context to read below, the heading is the question itself. */
function ForkQuestionTitle(props: ComponentProps<typeof ComposerBanner.Content>) {
  const fork = use(ForkQuestionContext);
  const collapsed = use(HeaderCollapsedContext);
  if (!fork?.question.forkContext) return <ComposerBanner.Content {...props} />;
  const { question } = fork.question;
  return (
    <ComposerBanner.Content {...props}>
      <span
        className={cn(
          "min-w-0 text-base leading-snug font-semibold text-foreground",
          collapsed ? "truncate" : "wrap-anywhere",
          promptIsRightToLeft(fork.prompt) ? "text-right" : "text-left",
        )}
        dir={markdownProseDirection(question)}
      >
        {question}
      </span>
    </ComposerBanner.Content>
  );
}

function ForkQuestionDismiss(props: ComponentProps<typeof ComposerBanner.Dismiss>) {
  return (
    <ComposerBanner.Dismiss {...props}>
      <BanIcon aria-hidden className="size-3.5" />
    </ComposerBanner.Dismiss>
  );
}

/**
 * A card in the conversation shows all its options at once. So does the composer, where the group
 * around them has the limit and what is above the options gives way first.
 */
function ForkQuestionScroll(props: ComponentProps<typeof ComposerBanner.Scroll>) {
  const fork = use(ForkQuestionContext);
  return (
    <ComposerBanner.Scroll
      {...props}
      className={cn(props.className, (fork?.inline || fork?.about) && "max-h-none")}
    />
  );
}

function ForkQuestionScrollGroup(props: ComponentProps<typeof ComposerBanner.ScrollGroup>) {
  const fork = use(ForkQuestionContext);
  if (fork?.about) return <ComposerScrollGroup {...props} />;
  return (
    <ComposerBanner.ScrollGroup
      {...props}
      className={cn(props.className, fork?.inline && "max-h-none")}
    />
  );
}

/** What stays free above the card, so that its header is never cut off. */
const GAP_ABOVE = 24;

/** As tall as the chat leaves it: a long reply, a terminal or a low window all take from it. */
function ComposerScrollGroup(props: ComponentProps<typeof ComposerBanner.ScrollGroup>) {
  const [group, setGroup] = useState<HTMLDivElement | null>(null);
  const [room, setRoom] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the room above the composer is known only to the laid-out DOM
  useLayoutEffect(() => {
    const overlay = group?.closest<HTMLElement>("[data-chat-composer-overlay]");
    const chat = overlay?.parentElement;
    if (!group || !overlay || !chat) return;
    const measure = () =>
      setRoom(chat.clientHeight - (overlay.offsetHeight - group.offsetHeight) - GAP_ABOVE);
    measure();
    return observeResize([chat, overlay], measure);
  }, [group]);
  return (
    <ComposerBanner.ScrollGroup
      {...props}
      ref={setGroup}
      className={cn(props.className, "max-h-[min(44rem,64dvh,var(--fork-card-room,100dvh))]")}
      style={
        room === null
          ? undefined
          : ({ "--fork-card-room": `${Math.max(room, 0)}px` } as CSSProperties)
      }
    />
  );
}

const ForkQuestionBanner = {
  ...ComposerBanner,
  Content: ForkQuestionTitle,
  Dismiss: ForkQuestionDismiss,
  Scroll: ForkQuestionScroll,
  ScrollGroup: ForkQuestionScrollGroup,
};

/** The question's text, or the longer context an agent gave with it. */
function ForkQuestionMarkdown({
  text,
  className = "",
  cwd,
  threadRef,
  ...props
}: Pick<ComponentProps<typeof ChatMarkdown>, "text" | "className" | "cwd" | "lineBreaks"> & {
  readonly threadRef: ScopedThreadRef;
}) {
  const fork = use(ForkQuestionContext);
  if (!fork || text !== fork.question.question)
    return (
      <ChatMarkdown {...props} text={text} className={className} cwd={cwd} threadRef={threadRef} />
    );
  if (fork.bare)
    return (
      <>
        <ChatMarkdown
          {...props}
          text={text}
          className={cn(className, "font-medium text-foreground")}
          cwd={cwd}
          threadRef={threadRef}
        />
        {fork.about}
      </>
    );
  if (fork.readingContext) return null;
  return (
    <ForkRequestContext
      question={text}
      text={fork.question.forkContext ?? text}
      expandable={!!fork.question.forkContext}
      cwd={cwd}
      threadRef={threadRef}
      className={className}
    />
  );
}

/** An option's words. With a context, its recommendation stands out. */
export function ForkOptionText({
  option,
  ...props
}: ComponentProps<"div"> & {
  readonly option: ComponentProps<typeof ForkDecisionOption>["option"];
}) {
  const fork = use(ForkQuestionContext);
  return fork?.question.forkContext && !fork.phone ? (
    <ForkDecisionOption option={option} />
  ) : (
    <div {...props} />
  );
}

function ForkOptionKey(props: ComponentProps<typeof Kbd>) {
  return use(ForkQuestionContext)?.inline ? (
    <span className="min-w-5 text-center text-xs text-muted-foreground tabular-nums">
      {props.children}
    </span>
  ) : (
    <Kbd {...props} />
  );
}

/** The radio of a card in the conversation has a lighter ring. */
export const useForkRadioClassName = () =>
  use(ForkQuestionContext)?.inline ? "border-input" : undefined;

/** The pieces the panel draws under upstream's names. */
export const pieces = {
  ChatMarkdown: ForkQuestionMarkdown,
  CollapsibleTrigger: ForkQuestionTrigger,
  ComposerBanner: ForkQuestionBanner,
  Kbd: ForkOptionKey,
};
