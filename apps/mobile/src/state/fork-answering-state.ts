import { useAtomValue } from "@effect/atom-react";
import {
  type Answering,
  NOT_ANSWERING,
  withClosedAnswering,
} from "@t3tools/client-runtime/state/fork-answering";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";

import { writeFileAtomically } from "../lib/atomic-file";
import { scopedThreadKey } from "../lib/scopedEntities";
import { appAtomRegistry } from "./atom-registry";
import { waitForComposerDraftsLoaded } from "./use-composer-drafts";

/** Fork: which request each thread's composer has open, and the ones the user closed. */

const answeringAtom = Atom.make<Readonly<Record<string, Answering>>>({}).pipe(Atom.keepAlive);

export const readAnswering = (threadKey: string): Answering =>
  appAtomRegistry.get(answeringAtom)[threadKey] ?? NOT_ANSWERING;

export const useAnswering = (threadKey: string): Answering =>
  useAtomValue(answeringAtom, (all) => all[threadKey] ?? NOT_ANSWERING);

export function setAnswering(threadKey: string, next: Answering) {
  if (next !== readAnswering(threadKey))
    appAtomRegistry.set(answeringAtom, {
      ...appAtomRegistry.get(answeringAtom),
      [threadKey]: next,
    });
}

const QUIET_MS = 2_000;
let lastKeyAt = Number.NEGATIVE_INFINITY;
/** A key in the reply box, also one that left it empty. */
export const noteReplyKey = () => void (lastKeyAt = performance.now());
/** So soon after one, the next is on its way, and nothing may open under it. */
export const typedJustNow = () => performance.now() - lastKeyAt < QUIET_MS;

/** The question what is typed goes to. None while it is folded away. */
export function readAttached({ environmentId, threadId }: ScopedThreadRef) {
  const { request, isShelved } = readAnswering(scopedThreadKey(environmentId, threadId));
  return isShelved ? null : request;
}

const decodeClosed = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)));
async function closedFile() {
  const { File, Paths } = await import("expo-file-system");
  // An earlier version kept the questions the user cleared here, in another form, which is let go.
  return new File(Paths.document, "fork-question-replies.json");
}
let closed: readonly string[] = [];
let writes: Promise<void> = Promise.resolve();
let loading: Promise<void> | undefined;
const readyAtom = Atom.make(false).pipe(Atom.keepAlive);

/** False until the closed ones are read, so that none of them opens by itself before that. */
export const useClosedQuestionsReady = () => useAtomValue(readyAtom);

export const loadClosedQuestions = () =>
  // What is typed decides whether a question may open, so that is read first.
  (loading ??= waitForComposerDraftsLoaded()
    .catch(() => undefined)
    .then(closedFile)
    .then((file) => (file.exists ? file.text() : ""))
    .catch(() => "")
    .then((text) => {
      const saved = decodeClosed(text);
      if (saved._tag === "Some")
        closed = closed.reduce((all, id) => withClosedAnswering(all, id), saved.value);
      appAtomRegistry.set(readyAtom, true);
    }));

/** The user closed or folded it, so it stays that way until they open it. */
export const isQuestionClosed = (id: string) => closed.includes(id);

export function closeQuestion(id: string) {
  const next = withClosedAnswering(closed, id);
  if (next === closed) return;
  closed = next;
  // What is on the device is read first, or it would be written over.
  writes = writes
    .then(loadClosedQuestions)
    .then(async () => writeFileAtomically(await closedFile(), JSON.stringify(closed)))
    .catch(() => undefined);
}
