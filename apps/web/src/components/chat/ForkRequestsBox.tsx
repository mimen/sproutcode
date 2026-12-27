import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxEntryId } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxLabel } from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ListChecksIcon } from "lucide-react";
import { useLayoutEffect, useState } from "react";
import { useRelativeTimeState } from "../../hooks/useRelativeTimeState";
import { observeResize } from "../../lib/observeResize";
import { InboxDue, InboxKindIcon, InboxQuick, useInboxKinds } from "../inbox/InboxFacts";
import { InboxLine, walkInboxLines } from "../inbox/InboxList";
import { Badge } from "../ui/badge";
import { ScrollArea } from "../ui/scroll-area";
import { useChatCanvas } from "./ChatCanvasContext";
import { showInChat } from "./forkChatPlace";
import { forkRequestsRoom, setForkRequestsBoxShown, useForkThreadInbox } from "./forkThreadInbox";
import type { useForkQuestions } from "./useForkQuestions";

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
  const canvas = useChatCanvas();
  const { open, nowMs } = useForkThreadInbox(questions);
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
  const shown = open.length > 0 && room !== null;
  const { environmentId, threadId } = threadRef;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the composer's Inbox button, in another subtree, gives way to this box only while the measured column has room for it
  useLayoutEffect(() => {
    if (!shown) return;
    const ref = { environmentId, threadId };
    setForkRequestsBoxShown(ref, true);
    return () => setForkRequestsBoxShown(ref, false);
  }, [shown, environmentId, threadId]);

  const requestOf = (entry: ForkInboxEntry) =>
    questions.inline.find((request) => request.requestId === entry.key);
  const topicOf = (entry: ForkInboxEntry) => {
    const request = requestOf(entry);
    const topic = request && forkInboxLabel(request);
    return topic && topic !== entry.title ? topic : kinds(entry.category).one;
  };
  const go = (entry: ForkInboxEntry) => {
    const request = requestOf(entry);
    if (request) return questions.onOpen(request);
    if (questions.cards.some((card) => card.id === entry.key))
      return showInChat(threadRef, entry.key);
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
            <Badge variant="input">{open.length}</Badge>
          </div>
          <ScrollArea radius="none" className="min-h-0">
            <div className="flex flex-col gap-1.5 p-2" onKeyDown={walkInboxLines}>
              {open.map((entry) => (
                <InboxLine
                  key={forkInboxEntryId(entry)}
                  icon={<InboxKindIcon category={entry.category} via={entry.via} />}
                  title={entry.title}
                  source={
                    <span dir="auto" className="block truncate">
                      {topicOf(entry)}
                    </span>
                  }
                  selected={questions.attached?.requestId === entry.key}
                  below={
                    <>
                      {entry.quick && <InboxQuick />}
                      {entry.due ? (
                        <InboxDue due={entry.due} nowMs={nowMs} />
                      ) : (
                        <Age since={entry.createdAt} />
                      )}
                    </>
                  }
                  onClick={() => go(entry)}
                />
              ))}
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
