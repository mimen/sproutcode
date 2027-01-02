import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ChevronRightIcon, ListChecksIcon } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { observeResize } from "../../lib/observeResize";
import { InboxDue, InboxKindIcon, InboxQuick, useInboxKinds } from "../inbox/InboxFacts";
import { InboxLine, walkInboxLines } from "../inbox/InboxList";
import { InboxNews } from "../inbox/InboxTalk";
import { useInboxActions } from "../inbox/useInboxActions";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { ScrollArea } from "../ui/scroll-area";
import { useChatCanvas } from "./ChatCanvasContext";
import { isReportedQuestion } from "./forkOpenedItems";
import { ForkThreadName } from "./ForkShownFrom";
import { forkRequestsRoom, setForkRequestsBoxShown } from "./forkThreadInbox";
import type { ForkRequestItem, useForkQuestions } from "./useForkQuestions";

type Questions = ReturnType<typeof useForkQuestions>;

/** Everything the thread asks, under its details card. Each line goes to its place in the chat. */
export function ForkRequestsBox({ questions }: { questions: Questions }) {
  return questions.threadRef ? (
    <RequestsBox questions={questions} threadRef={questions.threadRef} />
  ) : null;
}

function RequestsBox({
  questions,
  threadRef,
}: {
  questions: Questions;
  threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const kinds = useInboxKinds();
  const navigate = useNavigate();
  const { wake } = useInboxActions();
  const canvas = useChatCanvas();
  const { items, snoozed } = questions;
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [cardHeight, setCardHeight] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the details card's height is known only to the laid-out DOM
  useLayoutEffect(() => {
    const card = slot?.previousElementSibling;
    if (!(card instanceof HTMLElement)) return;
    const measure = () => setCardHeight(card.offsetHeight);
    measure();
    return observeResize(card, measure);
  }, [slot]);
  const room = canvas && cardHeight !== null ? forkRequestsRoom(canvas, cardHeight) : null;
  const shown = items.length + snoozed.length > 0 && room !== null;
  const { environmentId, threadId } = threadRef;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the composer's Inbox button, in another subtree, gives way to this box only while the measured column has room for it
  useLayoutEffect(() => {
    if (!shown) return;
    const ref = { environmentId, threadId };
    setForkRequestsBoxShown(ref, true);
    return () => setForkRequestsBoxShown(ref, false);
  }, [shown, environmentId, threadId]);

  const go = (item: ForkRequestItem) => {
    const { entry } = item;
    if (item.itemId || item.request || item.secret || entry.answeredIn || isReportedQuestion(entry))
      return questions.onOpen(item);
    void navigate({ to: "/bots/questions", search: { item: forkInboxEntryId(entry) } });
  };

  return (
    <div ref={setSlot}>
      {shown && (
        <section
          aria-label={gt`Requests`}
          data-fork-requests-box
          className="dropdown-glass isolate mt-3 grid grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-2xl contain-paint"
          style={{ maxHeight: room }}
        >
          <div className="flex h-11 items-center gap-2 border-b border-border/70 px-4 text-sm font-medium">
            <ListChecksIcon aria-hidden className="size-4 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{gt`Requests`}</span>
            <Badge variant="input">{items.length}</Badge>
          </div>
          <ScrollArea radius="none" className="min-h-0">
            <div className="flex flex-col gap-1.5 p-2" onKeyDown={walkInboxLines}>
              {items.map((item) => {
                const { entry } = item;
                const topic = item.topic && item.topic !== entry.title ? item.topic : null;
                return (
                  <InboxLine
                    key={item.key}
                    icon={<InboxKindIcon of={entry} />}
                    title={entry.title}
                    source={
                      <span dir="auto" className="block truncate">
                        {entry.answeredIn ? (
                          <ForkThreadName
                            threadRef={{
                              environmentId: entry.environmentId,
                              threadId: entry.threadId,
                            }}
                          />
                        ) : (
                          (topic ?? kinds(entry.category))
                        )}
                      </span>
                    }
                    selected={questions.current?.key === item.key}
                    below={
                      <>
                        {entry.quick && <InboxQuick />}
                        {item.news ? (
                          <InboxNews news={item.news} />
                        ) : entry.due ? (
                          <InboxDue due={entry.due} nowMs={nowMs} />
                        ) : (
                          <Age since={entry.createdAt} />
                        )}
                      </>
                    }
                    onClick={() => go(item)}
                  />
                );
              })}
              {snoozed.length > 0 && (
                <details className="group/snoozed">
                  <summary className="flex h-7 cursor-pointer list-none items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    <ChevronRightIcon aria-hidden className="size-3 group-open/snoozed:rotate-90" />
                    <span className="flex-1">{gt({ context: "sidebar section" })`Snoozed`}</span>
                    <span className="tabular-nums">{snoozed.length}</span>
                  </summary>
                  {snoozed.map((entry) => (
                    <div key={forkInboxEntryId(entry)} className="flex items-center gap-1 ps-2.5">
                      <span dir="auto" className="min-w-0 flex-1 truncate text-sm">
                        {entry.title}
                      </span>
                      <Button size="xs" variant="ghost-muted" onClick={() => void wake(entry)}>
                        {gt({ context: "verb, end a snooze now" })`Wake`}
                      </Button>
                    </div>
                  ))}
                </details>
              )}
            </div>
          </ScrollArea>
        </section>
      )}
    </div>
  );
}

function Age({ since }: { since: string }) {
  const age = useRelativeTimeState(since);
  return age.status === "relative" && <span className="shrink-0 tabular-nums">{age.value}</span>;
}
