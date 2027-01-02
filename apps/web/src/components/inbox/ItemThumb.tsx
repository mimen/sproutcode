import { useAtomValue } from "@effect/atom-react";
import type {
  ForkFeedbackInput,
  ForkFeedbackReason,
} from "@t3tools/client-runtime/state/fork-item-feedback";
import { FORK_FEEDBACK_WORDS_MAX, type ForkGivenFeedback } from "@t3tools/contracts/forkFeedback";
import type { KeybindingCommand } from "@t3tools/contracts/keybindings";
import { useGT } from "gt-react";
import { ThumbsDownIcon, ThumbsUpIcon, Undo2Icon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { useStableCallback } from "../../hooks/useStableCallback";
import { cn } from "../../lib/utils";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Kbd } from "../ui/kbd";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { inboxCommandOf, inboxShortcut, spendInboxKey } from "./inboxShortcuts";

const LINE =
  "flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 py-1 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent";

function Line(props: {
  mark?: ReactNode;
  keys?: string | null;
  onPress: () => void;
  label: string;
}) {
  return (
    <button type="button" className={LINE} onClick={props.onPress}>
      {props.mark}
      <span dir="auto" className="min-w-0 flex-1 wrap-break-word">
        {props.label}
      </span>
      {props.keys && <Kbd className="pointer-coarse:hidden">{props.keys}</Kbd>}
    </button>
  );
}

/**
 * Fork: more or less like this, beside Snooze on every item. It is about being sent the item, so it
 * answers nothing. Less counts with the first press, and a reason or a few words can follow.
 */
export function ItemThumb(props: {
  given: Omit<ForkGivenFeedback, "scope"> | undefined;
  reasons: readonly ForkFeedbackReason[];
  disabled: boolean;
  /** Resolves false where it was not saved. */
  onGive: (given: ForkFeedbackInput | null) => Promise<boolean>;
  /** It clears the item, so nothing is sent while the reasons are still open. */
  clears?: boolean;
  /** The keys of an Inbox page: R opens it, and on a request M and L rate at once. */
  keys?: "open" | "all";
}) {
  const gt = useGT();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { reasons, clears = false, onGive } = props;
  const [open, setOpen] = useState(false);
  const listed = JSON.stringify(props.given);
  /** What was pressed, until the list says something else than it did then. */
  const [sent, setSent] = useState<{
    readonly given: ForkFeedbackInput | null;
    readonly over: string | undefined;
    readonly saved?: true;
  }>();
  if (sent?.saved && sent.over !== listed) setSent(undefined);
  const given: ForkFeedbackInput | undefined = sent ? (sent.given ?? undefined) : props.given;
  const [words, setWords] = useState("");
  const latest = useRef(0);
  /** Pressed on this visit, so Z takes it back. */
  const isFresh = useRef(false);
  const field = useRef<HTMLInputElement>(null);

  const send = (next: ForkFeedbackInput | null) => {
    const shown = { given: next, over: listed };
    setSent(shown);
    isFresh.current = next !== null;
    const turn = ++latest.current;
    void onGive(next).then(
      (saved) => turn === latest.current && setSent(saved ? { ...shown, saved } : undefined),
    );
  };
  const give = (next: ForkFeedbackInput | null) => {
    if (clears && open) setSent({ given: next, over: listed });
    else send(next);
  };
  const close = () => {
    if (!open) return;
    setOpen(false);
    const typed = words.trim();
    const isTyped = given?.rating === "less" && typed !== (given.words ?? "");
    const last = isTyped ? { ...given, words: typed || undefined } : given;
    if (clears) {
      if (last) void onGive(last);
    } else if (isTyped) give(last!);
  };
  /** Closes with this as the last word. */
  const finish = (next: ForkFeedbackInput) => {
    setOpen(false);
    send(next);
  };
  const show = () => {
    setWords(given?.words ?? "");
    setOpen(true);
  };
  const withWords = (next: ForkFeedbackInput) => {
    const typed = words.trim();
    return typed ? { ...next, words: typed } : next;
  };
  const press = {
    more: () => finish({ rating: "more" }),
    less: () => give({ rating: "less" }),
    undo: () => {
      setWords("");
      give(null);
    },
    reason: ({ value, scope }: ForkFeedbackReason) =>
      finish(withWords({ rating: "less", reason: value, ...(scope ? { scope } : {}) })),
  };

  const onPageKey = useStableCallback((event: globalThis.KeyboardEvent) => {
    if (props.disabled || open) return;
    const command = inboxCommandOf(event, keybindings, { updateOpen: false });
    if (command === "inbox.feedback") {
      spendInboxKey(event);
      show();
    } else if (props.keys === "all" && command === "inbox.lessLikeThis") {
      spendInboxKey(event);
      show();
      press.less();
    } else if (props.keys === "all" && command === "inbox.moreLikeThis") {
      spendInboxKey(event);
      give({ rating: "more" });
    } else if (props.keys === "all" && command === "inbox.undo" && isFresh.current) {
      spendInboxKey(event);
      press.undo();
    }
  });
  const hasKeys = props.keys !== undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener for as long as the item is on an Inbox page
  useEffect(() => {
    if (!hasKeys) return;
    window.addEventListener("keydown", onPageKey);
    return () => window.removeEventListener("keydown", onPageKey);
  }, [hasKeys, onPageKey]);

  const keyOf = (command: KeybindingCommand) =>
    hasKeys ? inboxShortcut(keybindings, command) : null;
  const less = given?.rating === "less";
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target === field.current || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const reason = less ? reasons[Number(key) - 1] : undefined;
    const run = given
      ? key === "z"
        ? press.undo
        : reason && (() => press.reason(reason))
      : { m: press.more, l: press.less }[key];
    if (!run) return;
    event.preventDefault();
    event.stopPropagation();
    run();
  };
  const Mark = less ? ThumbsDownIcon : ThumbsUpIcon;
  const name = gt`More or less like this`;
  const openKey = keyOf("inbox.feedback");
  return (
    <Popover open={open} onOpenChange={(next) => (next ? show() : close())}>
      <PopoverTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost-muted"
            disabled={props.disabled}
            aria-label={given ? (less ? gt`Less like this` : gt`More like this`) : name}
            title={openKey ? `${name} (${openKey})` : name}
          />
        }
      >
        <Mark className={cn(given && "fill-current text-foreground")} />
      </PopoverTrigger>
      <PopoverPopup aria-label={name} align="end" width="sm" padding="none" onKeyDown={onKeyDown}>
        {!given ? (
          <div className="p-1">
            <Line
              mark={<ThumbsUpIcon aria-hidden className="size-4 shrink-0" />}
              label={gt`More like this`}
              keys="M"
              onPress={press.more}
            />
            <Line
              mark={<ThumbsDownIcon aria-hidden className="size-4 shrink-0" />}
              label={gt`Less like this`}
              keys="L"
              onPress={press.less}
            />
          </div>
        ) : (
          <>
            <div className="flex h-11 items-center gap-2.5 ps-3 pe-1.5 text-sm font-medium">
              <Mark aria-hidden className="size-4 shrink-0 fill-current" />
              <span className="min-w-0 flex-1 truncate">
                {less ? gt`Less like this` : gt`More like this`}
              </span>
              <Button size="xs" variant="ghost-muted" onClick={press.undo}>
                <Undo2Icon />
                {gt`Undo`}
                <Kbd className="pointer-coarse:hidden">Z</Kbd>
              </Button>
            </div>
            {less && (
              <div className="border-t p-1">
                {reasons.map((reason, index) => (
                  <Line
                    key={reason.value}
                    label={reason.label}
                    mark={
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          given.reason === reason.value && "bg-foreground",
                        )}
                      />
                    }
                    keys={String(index + 1)}
                    onPress={() => press.reason(reason)}
                  />
                ))}
                <form
                  className="p-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    close();
                  }}
                >
                  <Input
                    ref={field}
                    size="sm"
                    dir="auto"
                    value={words}
                    maxLength={FORK_FEEDBACK_WORDS_MAX}
                    aria-label={gt`In your own words`}
                    placeholder={gt`In your own words`}
                    onChange={(event) => setWords(event.currentTarget.value)}
                  />
                </form>
              </div>
            )}
          </>
        )}
      </PopoverPopup>
    </Popover>
  );
}
