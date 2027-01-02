import {
  type ForkInboxClient,
  forkInboxJobMachines,
  forkInboxSends,
  replayForkInboxJob,
} from "@t3tools/client-runtime/state/fork-inbox-actions";
import { formatEmailAddressList } from "@t3tools/client-runtime/state/fork-bots";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import { forkInboxBriefingId } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { forkInboxVersionId } from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  type AtomCommand,
  type AtomCommandOptions,
  runAtomCommand,
} from "@t3tools/client-runtime/state/runtime";
import * as Atom from "effect/reactivity/Atom";
import { getMessages, mSource } from "gt-react";
import { useEffect } from "react";

import { randomUUID } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import {
  forkInboxDataAtom,
  inboxThreadRef,
  readForkInboxItem,
  refreshForkInbox,
} from "../../state/forkInbox";
import { environmentSummaries } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import {
  commaDraftEdit,
  editCommaDraft,
  settleCommaDraftEdit,
  useCommaDraftEdits,
} from "../chat/commaDraftEdits";
import { settleSentAnswer } from "../chat/forkQuestionDrafts";
import { toastManager } from "../ui/toast";
import { connectInboxSession, inboxSession } from "./inboxSession";
import { tellUnlessOnCard } from "./useUnconfirmedSend";
import { leaveInboxUnsent, takeInboxUnsent } from "./inboxUnsent";

const run =
  <W, A, E>(command: AtomCommand<W, A, E>, options: AtomCommandOptions = {}) =>
  (value: W) =>
    runAtomCommand(appAtomRegistry, command, value, { reportFailure: false, ...options });

let messages: ForkInboxClient["messages"] = mSource;
/** Sends what an earlier window left, before any page of the Inbox is open. */
const client: ForkInboxClient = {
  respond: run(threadEnvironment.respondToUserInput),
  dismiss: run(threadEnvironment.dismissUserInput),
  snoozeQuestion: run(threadEnvironment.snoozeUserInput),
  snoozeItem: run(threadEnvironment.snoozeBotItem),
  startTurn: run(threadEnvironment.startTurn),
  actOnInbox: run(threadEnvironment.actOnInbox),
  interruptTurn: run(threadEnvironment.interruptTurn),
  cancelQueuedRun: run(threadEnvironment.cancelQueuedRun),
  actOnDraft: run(serverEnvironment.actOnCommaDraft),
  answerSecret: run(serverEnvironment.answerSecretRequest),
  scheduleTask: run(serverEnvironment.upsertScheduledTask),
  readThread: readThreadShell,
  refresh: refreshForkInbox,
  readItem: readForkInboxItem,
  newId: randomUUID,
  get messages() {
    return messages;
  },
  // What went wrong is on the entry itself, which is back in the list.
  notify: () => undefined,
  onSent: (job) => {
    settleCommaDraftEdit(job);
    if (job.type === "answer" && !job.dismisses)
      settleSentAnswer(inboxThreadRef(job), job.requestId);
  },
  holds: true,
};

const connectedAtom = Atom.make((get) =>
  get(environmentSummaries.environmentsAtom)
    .flatMap(({ environmentId, connectionState }) =>
      connectionState === "connected" ? [environmentId] : [],
    )
    .join(),
);

let installed = false;
function install() {
  if (installed) return;
  installed = true;
  void getMessages().then((resolve) => {
    messages = resolve;
  });
  connectInboxSession({
    reachable: (job) => {
      const connected = appAtomRegistry.get(connectedAtom).split(",");
      return forkInboxJobMachines(job).every((id) => connected.includes(id));
    },
    replay: (job, submission, sendBy) => replayForkInboxJob(client, job, submission, sendBy),
    sends: forkInboxSends(
      {
        get messages() {
          return messages;
        },
        notify: ({ type, title, description, about }) =>
          tellUnlessOnCard(about, () => {
            toastManager.add({ type, title, ...(description ? { description } : {}) });
          }),
      },
      (job) => {
        if (job.type !== "draft" || job.action.type !== "send" || !job.written) return;
        const { action, written } = job;
        const draft = { ...written, ...job };
        if (commaDraftEdit(useCommaDraftEdits.getState().edits, draft).isEdited) return;
        editCommaDraft(draft, {
          text: action.text,
          ...(action.subject === undefined ? {} : { subject: action.subject }),
          ...(action.to ? { toText: formatEmailAddressList(action.to) } : {}),
          ...(action.cc ? { ccText: formatEmailAddressList(action.cc) } : {}),
        });
      },
    ),
    stillOpen: (closes) => {
      const { entries, updates, briefings } = appAtomRegistry.get(forkInboxDataAtom);
      return (
        updates.some((update) => closes.includes(forkInboxUpdateId(update))) ||
        entries.some((entry) => closes.includes(forkInboxVersionId(entry))) ||
        briefings.some((briefing) => closes.includes(forkInboxBriefingId(briefing)))
      );
    },
  });
  appAtomRegistry.subscribe(connectedAtom, () => inboxSession.resume());
  window.addEventListener("pagehide", () => {
    inboxSession.flush(true);
    leaveInboxUnsent();
  });
  const takeOver = () => {
    const wait = takeInboxUnsent((saved) => inboxSession.restore(saved));
    if (wait !== null) setTimeout(takeOver, wait + 100);
  };
  takeOver();
}

/** Keeps sending what waits for a connection, wherever in the app the user is. */
export function useInboxDelivery() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts the one delivery of this window, which lives as long as the app
  useEffect(install, []);
}
