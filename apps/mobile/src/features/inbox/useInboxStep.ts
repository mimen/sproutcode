import type { ForkInboxPage } from "@t3tools/client-runtime/state/fork-inbox-phone-stream";
import * as Atom from "effect/reactivity/Atom";
import { useGT } from "gt-react-native";
import { Keyboard } from "react-native";

import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import { appAtomRegistry } from "../../state/atom-registry";
import { useInboxNavigation } from "./useInboxNavigation";

/** The next item comes up under the finger that dealt with the last one, so it waits this long. */
const SETTLE_MS = 500;
export const inboxSettlingAtom = Atom.make(false).pipe(Atom.keepAlive);
let settling: ReturnType<typeof setTimeout> | undefined;
function settle() {
  clearTimeout(settling);
  appAtomRegistry.set(inboxSettlingAtom, true);
  settling = setTimeout(() => appAtomRegistry.set(inboxSettlingAtom, false), SETTLE_MS);
}

/** Turns the page to a request, an update or a report, by the menu, a swipe or after an answer. */
export function useInboxTurn() {
  const { openEntry, openReport } = useInboxNavigation();
  return (to: ForkInboxPage, by?: "answer") => {
    Keyboard.dismiss();
    if (by) settle();
    if (to.report) openReport(to.id);
    else openEntry(to.id);
  };
}

/** What a swipe on the page does, for the menu: a screen reader and a keyboard cannot swipe. */
export function useInboxSteps(around: {
  readonly previous: ForkInboxPage | undefined;
  readonly next: ForkInboxPage | undefined;
}): AppBarMenuItem {
  const gt = useGT();
  const turnTo = useInboxTurn();
  const item = (id: "previous" | "next", title: string, icon: string): AppBarMenuItem => {
    const to = around[id];
    return { id, title, icon, disabled: !to, onPress: () => to && turnTo(to) };
  };
  return {
    id: "steps",
    inline: true,
    items: [
      item("previous", gt`Previous item`, "chevron.up"),
      item("next", gt`Next item`, "chevron.down"),
    ],
  };
}
