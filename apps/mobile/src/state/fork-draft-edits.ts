// fork: comma-drafts. What the user changed in message drafts, in a file of its own on this phone.
import {
  createForkDraftEdits,
  type ForkDraftEdits,
  type ForkStoredDraftEdit,
  readForkDraftEdit,
} from "@t3tools/client-runtime/state/fork-draft-edits";

import { writeFileAtomically } from "../lib/atomic-file";
import { appAtomRegistry } from "./atom-registry";

/** Long enough for a few letters to be one write. */
const WRITE_AFTER_MS = 300;

async function savedFile() {
  const { File, Paths } = await import("expo-file-system");
  return new File(Paths.document, "fork-draft-edits.json");
}

let timer: ReturnType<typeof setTimeout> | null = null;
let writing: Promise<void> = Promise.resolve();

export const draftEdits = createForkDraftEdits({
  registry: appAtomRegistry,
  write: () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => void flushDraftEdits(), WRITE_AFTER_MS);
  },
});

/** Ends once the file has what is on screen. One that cannot be written is kept until the app closes. */
export function flushDraftEdits(): Promise<void> {
  if (timer === null) return writing;
  clearTimeout(timer);
  timer = null;
  const last = writing;
  writing = (async () => {
    await last;
    // Written before the file was read, it would take the place of what an earlier run left.
    await loadDraftEdits();
    const edits = appAtomRegistry.get(draftEdits.editsAtom);
    await writeFileAtomically(await savedFile(), JSON.stringify([...edits]));
  })().catch(() => undefined);
  return writing;
}

async function read(): Promise<ForkDraftEdits> {
  const file = await savedFile();
  const saved: unknown = file.exists ? JSON.parse(await file.text()) : [];
  const edits = new Map<string, ForkStoredDraftEdit>();
  for (const [key, value] of Array.isArray(saved) ? (saved as [string, unknown][]) : []) {
    const edit = readForkDraftEdit(value, Date.now());
    if (edit) edits.set(key, edit);
  }
  return edits;
}

let loading: Promise<void> | null = null;
export const loadDraftEdits = () =>
  (loading ??= read()
    .then(draftEdits.restore)
    .catch(() => undefined));
