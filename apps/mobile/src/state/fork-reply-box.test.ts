/* oxlint-disable t3code/no-mock-soup-in-tests -- The phone's own stores run as they are. Made up are its disk, its server and the native modules Node cannot load, which have no other seam. */
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxDraftItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import type { DraftComposerAttachment } from "../lib/composerImages";

const phone = vi.hoisted(() => ({
  ids: 0,
  disk: new Map<string, string>(),
  /** The files of each message the server got. */
  arrived: [] as unknown[],
  /** Uploads the app told the server to delete. */
  released: [] as string[],
}));

vi.mock("expo-file-system", () => {
  class Directory {
    readonly name: string;
    constructor(_parent: unknown, name: string) {
      this.name = name;
    }
    create() {}
    list() {
      return [];
    }
  }
  class File {
    readonly parentDirectory = null;
    readonly name: string;
    constructor(_parent: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return phone.disk.has(this.name);
    }
    create() {}
    delete() {
      phone.disk.delete(this.name);
    }
    async text() {
      return phone.disk.get(this.name) ?? "";
    }
    write(value: string) {
      phone.disk.set(this.name, value);
    }
    moveSync(to: File) {
      phone.disk.set(to.name, phone.disk.get(this.name)!);
      phone.disk.delete(this.name);
    }
  }
  return { Directory, File, FileMode: {}, Paths: { document: { uri: "file:///documents" } } };
});
vi.mock("@t3tools/client-runtime/state/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@t3tools/client-runtime/state/runtime")>()),
  runAtomCommand: async (
    _registry: unknown,
    command: string,
    value: { readonly input: { readonly message: { readonly attachments: unknown } } },
  ) => {
    if (command === "startTurn") phone.arrived.push(value.input.message.attachments);
    const AsyncResult = await import("effect/reactivity/AsyncResult");
    return AsyncResult.success({});
  },
}));
vi.mock("./threads", async () => {
  const Atom = await import("effect/reactivity/Atom");
  const shell = Atom.make({ runtimeMode: "full-access", interactionMode: "default" });
  return {
    environmentThreadShells: { threadShellsAtom: Atom.make([]), threadShellAtom: () => shell },
    threadEnvironment: { startTurn: "startTurn" },
  };
});
vi.mock("./server", () => ({ serverEnvironment: {} }));
vi.mock("./fork-inbox", async () => {
  const Atom = await import("effect/reactivity/Atom");
  const AsyncResult = await import("effect/reactivity/AsyncResult");
  const none = Atom.make(AsyncResult.initial());
  return { forkInbox: { inboxList: () => none, inboxItem: () => none, inboxHistory: () => none } };
});
vi.mock("./presentation", async () => {
  const Atom = await import("effect/reactivity/Atom");
  return {
    environmentSummariesAtom: Atom.make([{ environmentId: "m5", connectionState: "connected" }]),
  };
});
vi.mock("../features/threads/use-thread-list-now", () => ({ useThreadListNow: () => "" }));
vi.mock("react-native", () => ({ AppState: {} }));
vi.mock("expo-image-picker", () => ({}));
vi.mock("../lib/uuid", () => ({ uuidv4: () => `id-${++phone.ids}` }));
vi.mock("../components/ui/Dialog", () => ({}));
vi.mock("../lib/attachmentUpload", () => ({
  releasePendingAttachmentUploads: async (_environmentId: string, ids: readonly string[]) =>
    void phone.released.push(...ids),
}));
vi.mock("../features/sharing/incoming-share-storage", () => ({
  loadIncomingShareDrafts: async () => [],
}));
vi.mock("./assets", () => ({ assetEnvironment: {} }));
vi.mock("./attachments", () => ({ attachmentEnvironment: {} }));
vi.mock("./session", () => ({ environmentSession: {} }));

import { uploadedFiles } from "./fork-answer-files";
import { inboxActions, inboxMessageDraftKey, undoInboxAnswer } from "./fork-inbox-list";
import { sendFromReplyBox } from "./fork-reply-box";
import {
  appendComposerDraftAttachments,
  getComposerDraftSnapshot,
  setComposerDraftText,
  waitForComposerDraftsLoaded,
} from "./use-composer-drafts";

const ref = { environmentId: EnvironmentId.make("m5"), threadId: ThreadId.make("stall") };
const WORDS = "Like this one";
const entry = {
  ...ref,
  key: "thanks",
  type: "draft",
  version: "1",
  title: "Thanks",
  botId: "stall",
} as ForkInboxEntry;
const draft = {
  type: "comma_draft",
  id: "thanks",
  text: "Thanks",
} as unknown as ForkInboxDraftItem;
const photo = {
  id: "photo",
  type: "image",
  name: "stall.png",
  mimeType: "image/png",
  sizeBytes: 3,
  fileUri: "file:///documents/stall.png",
  uploadedAttachmentId: "uploaded-photo",
  uploadEnvironmentId: ref.environmentId,
} as unknown as DraftComposerAttachment;

it("keeps a file through Undo, and lets go of its upload once the words are out", async () => {
  const key = inboxMessageDraftKey("thanks");
  await waitForComposerDraftsLoaded();
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  const press = () => {
    const attachments = uploadedFiles(key, ref.environmentId)!;
    sendFromReplyBox(key, (box) =>
      inboxActions.say(entry, draft, WORDS, { text: WORDS, attachments }, undefined, box),
    );
  };
  setComposerDraftText(key, WORDS);
  appendComposerDraftAttachments(key, [photo]);

  press();
  expect(getComposerDraftSnapshot(key)).toMatchObject({ text: "", attachments: [] });
  await vi.advanceTimersByTimeAsync(5_000);
  undoInboxAnswer();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(getComposerDraftSnapshot(key)).toMatchObject({ text: WORDS, attachments: [photo] });
  expect(phone).toMatchObject({ arrived: [], released: [] });

  press();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(phone.released).toEqual([]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(phone.arrived).toEqual([[expect.objectContaining({ id: "uploaded-photo" })]]);
  vi.useRealTimers();
  await vi.waitFor(() => expect(phone.released).toEqual(["uploaded-photo"]));
});

it("lets nothing open under the reply box until two seconds after its last key", async () => {
  const { noteReplyKey, typedJustNow } = await import("./fork-answering-state");
  vi.useFakeTimers({ toFake: ["performance"] });
  onTestFinished(() => void vi.useRealTimers());
  expect(typedJustNow()).toBe(false);
  noteReplyKey();
  vi.advanceTimersByTime(1_900);
  expect(typedJustNow()).toBe(true);
  vi.advanceTimersByTime(200);
  expect(typedJustNow()).toBe(false);
});
