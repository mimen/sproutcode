/* oxlint-disable t3code/no-mock-soup-in-tests -- The line runs as it is. Made up are the app's stores and the native parts Node cannot load, which have no other seam. */
import * as Atom from "effect/reactivity/Atom";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

const undo = vi.hoisted(() => vi.fn(() => "the question"));

vi.mock("react-native", () => ({
  View: (props: {
    readonly children?: ReactNode;
    readonly style?: { readonly bottom?: number };
  }) => <div data-bottom={props.style?.bottom}>{props.children}</div>,
}));
vi.mock("@react-navigation/native", () => ({ useIsFocused: () => true }));
vi.mock("../../components/ui/Toast", () => ({
  Toast: (props: {
    readonly message: string;
    readonly action?: { readonly label: string; readonly onPress: () => void };
  }) => (
    <button onClick={props.action?.onPress} data-message={props.message}>
      {props.action?.label}
    </button>
  ),
}));
vi.mock("../../state/atom-registry", async () => {
  const AtomRegistry = await import("effect/reactivity/AtomRegistry");
  return { appAtomRegistry: AtomRegistry.make() };
});
vi.mock("../../state/fork-inbox-list", () => ({
  inboxAtoms: { inboxAtom: Atom.make({ updates: [] }) },
  inboxNoticeAtom: Atom.make(null),
  inboxRatedAtom: Atom.make(null),
  inboxReadingAtom: Atom.make(null),
  inboxSession: {
    stateAtom: Atom.make({
      pending: [
        { id: "1", kind: "reply", closes: [], did: { type: "accepted", name: "Sound check" } },
      ],
    }),
  },
  undoInboxAnswer: undo,
}));
vi.mock("./useInboxNavigation", () => ({
  useInboxNavigation: () => ({ openEntry: vi.fn(), openReport: vi.fn(), openThread: vi.fn() }),
}));

import { InboxLineHost, InboxToast } from "./InboxToast";

it("keeps one Undo while the page under it loads, is drawn anew and gives way to the next", () => {
  const at = document.createElement("div");
  document.body.append(at);
  const root = createRoot(at);
  onTestFinished(() => {
    act(() => root.unmount());
    at.remove();
  });
  const show = (page: string, bottom: number) =>
    act(() =>
      root.render(
        <InboxLineHost>
          <div key={page}>
            <InboxToast bottom={bottom} above={<i>Show options</i>} foot={100} />
          </div>
        </InboxLineHost>,
      ),
    );
  show("loading", 640);
  const pressed = at.querySelector("button")!;
  expect(pressed.textContent).toBe("Undo");
  // The next item is on screen by then, so it names the one it brings back.
  expect(pressed.dataset.message).toBe("Accepted “Sound check”");
  // A finger that went down before the item had loaded comes up after it.
  show("loaded", 640);
  show("next", 120);
  expect(at.querySelectorAll("button")).toHaveLength(1);
  expect(pressed.isConnected).toBe(true);
  expect(pressed.closest("[data-bottom]")?.getAttribute("data-bottom")).toBe("120");
  act(() => pressed.click());
  expect(undo).toHaveBeenCalledOnce();

  act(() => root.render(<InboxLineHost>{null}</InboxLineHost>));
  expect(at.querySelector("button")).toBeNull();
});
