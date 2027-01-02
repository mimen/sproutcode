import * as Atom from "effect/reactivity/Atom";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";

import { forkInboxUpdateId } from "./forkInboxAtoms.ts";
import {
  canDismissForkInboxTogether,
  canSnoozeForkInboxTogether,
  type ForkInboxEntry,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "./forkInboxList.ts";
import type { ForkInboxSessionState } from "./forkInboxSession.ts";
import type { ForkInboxStreamLine } from "./forkInboxStream.ts";

/** Fork: several items of the Inbox picked at once, the same on the web and the phone. */

/**
 * Picked by version, so an item its bot rewrites drops out: the user has not seen what it says now.
 */
export interface ForkInboxSelection {
  /** The phone shows its circles before anything is picked. */
  readonly active: boolean;
  readonly picked: ReadonlySet<string>;
  /** What the last action was done to. Those that fail are picked again. */
  readonly acted: ReadonlySet<string>;
  readonly anchor: string | null;
  /** What the last range added, which the next one from the same anchor replaces. */
  readonly range: ReadonlySet<string>;
}

const NOTHING: ReadonlySet<string> = new Set();
const IDLE: ForkInboxSelection = {
  active: false,
  picked: NOTHING,
  acted: NOTHING,
  anchor: null,
  range: NOTHING,
};

export function createForkInboxSelection(registry: AtomRegistry.AtomRegistry) {
  const atom = Atom.make<ForkInboxSelection>(IDLE).pipe(
    Atom.keepAlive,
    Atom.withLabel("fork-inbox:selection"),
  );
  const change = (next: (state: ForkInboxSelection) => ForkInboxSelection) =>
    registry.update(atom, next);
  return {
    atom,
    start: (id?: string) =>
      registry.set(atom, {
        ...IDLE,
        active: true,
        ...(id === undefined ? {} : { picked: new Set([id]), anchor: id }),
      }),
    /** `on` is how its row looks, which counts one that came back. */
    toggle: (id: string, on: boolean) =>
      change((state) => {
        const picked = new Set(state.picked);
        const acted = new Set(state.acted);
        acted.delete(id);
        if (on) picked.delete(id);
        else picked.add(id);
        return { active: true, picked, acted, anchor: id, range: NOTHING };
      }),
    /** Everything from the last one picked to this one, in the order the list shows. */
    rangeTo: (id: string, order: readonly string[]) =>
      change((state) => {
        const from = state.anchor === null ? -1 : order.indexOf(state.anchor);
        const to = order.indexOf(id);
        const picked = new Set(state.picked);
        for (const one of state.range) picked.delete(one);
        if (from < 0 || to < 0)
          return { ...state, active: true, picked: picked.add(id), anchor: id, range: NOTHING };
        const added = order
          .slice(Math.min(from, to), Math.max(from, to) + 1)
          .filter((one) => !picked.has(one));
        return {
          ...state,
          active: true,
          picked: new Set([...picked, ...added]),
          range: new Set(added),
        };
      }),
    all: (ids: readonly string[]) =>
      change((state) => ({
        ...state,
        active: true,
        picked: new Set([...state.picked, ...ids]),
        range: NOTHING,
      })),
    /** Takes them out as they leave. What the action left alone stays picked. */
    act: (ids: readonly string[]) =>
      change((state) => {
        const acted = new Set(ids);
        const picked = new Set([...state.picked].filter((id) => !acted.has(id)));
        return { ...IDLE, active: picked.size > 0, picked, acted };
      }),
    end: () => registry.set(atom, IDLE),
  };
}
export type ForkInboxSelectionStore = ReturnType<typeof createForkInboxSelection>;

/** Whether its row is ticked. */
export const isForkInboxPicked = (
  { picked, acted }: ForkInboxSelection,
  errors: ForkInboxSessionState["errors"],
  id: string,
) => picked.has(id) || (acted.has(id) && errors.has(id));

/** What of the list on screen is picked, and what can be done to it. */
export function planForkInboxSelection(
  selection: ForkInboxSelection,
  errors: ForkInboxSessionState["errors"],
  list: {
    readonly open: readonly ForkInboxEntry[];
    readonly updates: readonly ForkInboxUpdateEntry[];
  },
  nowMs: number,
) {
  const entries = list.open.filter((entry) =>
    isForkInboxPicked(selection, errors, forkInboxVersionId(entry)),
  );
  const updates = list.updates.filter((update) =>
    isForkInboxPicked(selection, errors, forkInboxUpdateId(update)),
  );
  return {
    count: entries.length + updates.length,
    snooze: entries.filter((entry) => canSnoozeForkInboxTogether(entry, nowMs)),
    dismiss: entries.filter(canDismissForkInboxTogether),
    gotIt: updates,
    /** What came back from the last action, also once its bot changed it. */
    failed: [...selection.acted].filter((id) => errors.has(id)).length,
  };
}
export type ForkInboxSelectionPlan = ReturnType<typeof planForkInboxSelection>;

/** The ids to pick among the rows on screen, in their order. What already left can't be picked. */
export const forkInboxPickable = (
  lines: readonly (
    | ForkInboxStreamLine<ForkInboxEntry>
    | { readonly type: "machine" | "more" | "report" | "foot" }
  )[],
): readonly string[] =>
  lines.flatMap((line) =>
    line.type === "entry" && !line.closed
      ? [forkInboxVersionId(line.entry)]
      : line.type === "update" && !line.closed
        ? [forkInboxUpdateId(line.update)]
        : [],
  );
