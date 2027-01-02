import type { pickedTags } from "@t3tools/client-runtime/state/fork-answering";
import { useGT } from "gt-react-native";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { type SharedValue } from "react-native-reanimated";

import { useComposerBottomInset } from "../../components/ComposerSurface";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { ANSWER_CARD_HEAD, answersCoverAction } from "./forkAnswerCardLayout";
import {
  AnswerCardBody,
  AnswerCardControl,
  AnswerCardError,
  AnswerCardNote,
  AnswerCardTopic,
  useAnswerCardHeight,
} from "./ForkAnswerCardParts";
import { ForkPickTags, PICK_TAGS_HEIGHT } from "./ForkPickTags";
import { FILES_HEIGHT } from "./ForkReplyComposer";

/**
 * Whether the answers on a page's reply box are open. They fold by themselves only where they would
 * lie over the page's own button, and never once the user did something with them.
 */
export function useAnswerFold(input: {
  /** The page has a button that does it, such as Ship. */
  readonly hasAction: boolean;
  /** What the page leaves free for the box, once it is laid out. */
  readonly room: number | null;
  readonly isTouched: boolean;
}) {
  const [own, setOwn] = useState<boolean | null>(null);
  const [openHeight, setOpenHeight] = useState<number | null>(null);
  const [isCovering, setCovering] = useState(false);
  const covers = answersCoverAction({ ...input, openHeight });
  if (!input.isTouched && covers !== isCovering) setCovering(covers);
  const isFolded = own ?? isCovering;
  return {
    isFolded,
    onFold: setOwn,
    /** The height of the box with what is on it. */
    onHeight: (height: number) => {
      if (!isFolded && !input.isTouched) setOpenHeight(height);
    },
  };
}

/** Fork: the answers on top of the box they go out with. They fold into the line that names them. */
export function ForkAttachedAnswers(
  props: Omit<ComponentProps<typeof AnswerCardBody>, "maxHeight" | "isTyping"> & {
    readonly icon: ReactNode;
    /** The question itself, or what it is about. */
    readonly topic: string;
    readonly isFolded: boolean;
    readonly onFold: (isFolded: boolean) => void;
    /** Goes back to the question before this one. */
    readonly onBack?: (() => void) | undefined;
    readonly count?: { readonly at: number; readonly of: number } | null | undefined;
    readonly tags: ReturnType<typeof pickedTags>;
    /** Lets go of an answer, where that is not the same as picking it again. */
    readonly onClear: (value: string) => void;
    readonly rowHeight: SharedValue<number | null>;
    readonly hasFiles: boolean;
    /** How much of the page stays in sight above the answers. */
    readonly keep?: number | undefined;
  },
) {
  const gt = useGT();
  const {
    icon,
    topic,
    isFolded,
    onFold,
    onBack,
    count,
    tags,
    onClear,
    rowHeight,
    hasFiles,
    keep,
    ...body
  } = props;
  const isTyping = useKeyboardState((keyboard) => keyboard.isVisible);
  const { style, resting } = useAnswerCardHeight({
    rowHeight,
    filesHeight: hasFiles && isTyping ? FILES_HEIGHT : 0,
    bottomInset: useComposerBottomInset(),
    keep,
  });
  const fold = isFolded ? gt`Show answers` : gt`Hide answers`;
  const toggle = () => onFold(!isFolded);
  const hasBack = onBack !== undefined && !isFolded;
  return (
    <Animated.View testID="fork-answer-card" style={style}>
      <View
        className={cn("flex-row items-start pr-1", hasBack ? "pl-1" : "pl-4")}
        style={{ minHeight: ANSWER_CARD_HEAD }}
      >
        {hasBack ? (
          <AnswerCardControl
            icon="chevron.left"
            label={gt`Previous question`}
            width={36}
            onPress={onBack}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={topic}
          accessibilityHint={fold}
          accessibilityState={{ expanded: !isFolded }}
          className="min-h-[44px] min-w-0 flex-1 flex-row items-center gap-2 py-2 active:opacity-60"
          onPress={toggle}
        >
          <AnswerCardTopic icon={icon} topic={topic} whole={!isFolded} />
        </Pressable>
        {count ? (
          <View className="h-[44px] justify-center pl-2">
            <AppText
              accessibilityLiveRegion="polite"
              textRole="footnote"
              className="tabular-nums text-foreground-muted"
            >
              {gt`${{ at: count.at }} of ${{ total: count.of }}`}
            </AppText>
          </View>
        ) : null}
        <AnswerCardControl
          icon={isFolded ? "chevron.up" : "chevron.down"}
          label={fold}
          expanded={!isFolded}
          width={44}
          onPress={toggle}
        />
      </View>
      {isFolded ? (
        <>
          {body.error ? <AnswerCardError>{body.error}</AnswerCardError> : null}
          {/* Folded, the card still says what Send would send. */}
          {body.sends ? <AnswerCardNote>{body.sends}</AnswerCardNote> : null}
          <View className="h-px bg-border" />
        </>
      ) : (
        <AnswerCardBody
          key={body.question.id}
          {...body}
          isTyping={isTyping}
          maxHeight={resting - (tags.length > 0 ? PICK_TAGS_HEIGHT : 0)}
        />
      )}
      <ForkPickTags tags={tags} disabled={body.disabled} onClear={onClear} />
    </Animated.View>
  );
}
