import { useAtomValue } from "@effect/atom-react";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  type ForkInboxEntry,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  createForkInboxSelection,
  isForkInboxPicked,
  planForkInboxSelection,
} from "@t3tools/client-runtime/state/fork-inbox-selection";
import { forkInboxFailedLabel } from "@t3tools/client-runtime/state/fork-inbox-text";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { useGT, useMessages } from "gt-react";
import { CheckIcon, XIcon } from "lucide-react";
import {
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
  use,
  useEffect,
} from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { useStableCallback } from "../../hooks/useStableCallback";
import { isEditableFocused } from "../../lib/editableFocus";
import { isScopedSelectAllEvent } from "../../lib/selectAll";
import { cn } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readEnvironmentScope } from "../../state/session";
import { SnoozeMenu } from "../chat/ForkInboxSnooze";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { inboxSession } from "./inboxSession";
import { setInboxUpdateDone } from "./inboxUpdateDone";
import type { InboxActions } from "./useInboxActions";

export const inboxSelection = createForkInboxSelection(appAtomRegistry);

interface Picking {
  /** What can be picked, in the order of the list, read when a range is made. */
  readonly order: () => readonly string[];
  /** Opens what can be done to all that is picked. False where there is only this one. */
  readonly openMenu: (event: MouseEvent) => boolean;
}
/** Only the list in front has one, so the same rows elsewhere are not ticked. */
export const InboxPicking = createContext<Picking | null>(null);

/** A row that can be ticked. Its checkbox stands where its icon is, or in the margin without one. */
export function InboxPickable(props: {
  /** The version on screen. */
  id: string;
  title: string;
  icon: boolean;
  children: ReactNode;
}) {
  const { id } = props;
  const gt = useGT();
  const picking = use(InboxPicking);
  const active = useAtomValue(inboxSelection.atom, (state) => state.active);
  const inHand = useAtomValue(inboxSelection.atom, ({ picked, acted }) =>
    picked.has(id) ? "picked" : acted.has(id) ? "acted" : null,
  );
  const failed = useAtomValue(inboxSession.stateAtom, ({ errors }) => errors.has(id));
  const isPicked = inHand === "picked" || (inHand === "acted" && failed);
  // One that came back keeps its tick, also when nothing else is picked.
  const shown = active || isPicked;
  if (!picking) return props.children;
  const pick = (range: boolean) =>
    range ? inboxSelection.rangeTo(id, picking.order()) : inboxSelection.toggle(id, isPicked);
  return (
    <div
      className={cn(
        "group/pick relative rounded-lg",
        isPicked && "bg-primary/8 dark:bg-primary/20",
      )}
      data-picking={shown || undefined}
      onClickCapture={(event) => {
        if (!(event.shiftKey || event.metaKey || event.ctrlKey)) return;
        event.preventDefault();
        event.stopPropagation();
        pick(event.shiftKey);
      }}
      onContextMenuCapture={(event) => {
        if (!isPicked || !picking.openMenu(event)) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      // A range must not select the words between.
      onMouseDown={(event) => event.shiftKey && event.preventDefault()}
    >
      {props.children}
      <span
        className={cn(
          "absolute top-0 flex h-8 items-center justify-center",
          // The margin of the list is as wide as the box, so a row without an icon keeps its place.
          props.icon ? "start-0.5 w-8" : "-start-2 w-4.5",
          !shown &&
            "opacity-0 group-hover/pick:opacity-100 focus-within:opacity-100 pointer-coarse:hidden",
        )}
      >
        <Checkbox
          className={props.icon ? undefined : "size-3.5 sm:size-3.5"}
          aria-label={gt`Select ${{ title: props.title }}`}
          checked={isPicked}
          onCheckedChange={() => pick(false)}
        />
      </span>
    </div>
  );
}

/** Hides the icon a checkbox stands on. */
export const PICKED_ICON =
  "group-data-picking/pick:invisible pointer-fine:group-hover/pick:invisible group-has-[[data-slot=checkbox]:focus-visible]/pick:invisible";

/** Picking in one list: its keys, its bar, and what the rows need to know of each other. */
export function useInboxSelecting(props: {
  open: readonly ForkInboxEntry[];
  updates: readonly ForkInboxUpdateEntry[];
  nowMs: number;
  actions: Pick<InboxActions, "snoozeTogether" | "dismissTogether" | "acknowledgeTogether">;
  order: () => readonly string[];
  /** These versions left the list together. */
  onLeft: (versions: ReadonlySet<string>) => void;
}) {
  const { actions } = props;
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const readPlan = () => {
    const may = ({ environmentId }: Pick<ForkInboxEntry, "environmentId">) =>
      readEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
    const plan = planForkInboxSelection(
      appAtomRegistry.get(inboxSelection.atom),
      appAtomRegistry.get(inboxSession.stateAtom).errors,
      props,
      props.nowMs,
    );
    return {
      ...plan,
      snooze: plan.snooze.filter(may),
      dismiss: plan.dismiss.filter(may),
      gotIt: plan.gotIt.filter(may),
    };
  };
  const leave = (ids: readonly string[], act: () => void) => {
    if (ids.length === 0) return;
    // What is done now has an Undo of its own.
    setInboxUpdateDone(null);
    inboxSelection.act(ids);
    act();
    props.onLeft(new Set(ids));
  };
  const run = {
    snooze: (until: string | null) => {
      const { snooze } = readPlan();
      if (until) leave(snooze.map(forkInboxVersionId), () => actions.snoozeTogether(snooze, until));
    },
    dismiss: () => {
      const { dismiss } = readPlan();
      leave(dismiss.map(forkInboxVersionId), () => actions.dismissTogether(dismiss));
    },
    gotIt: () => {
      const { gotIt } = readPlan();
      leave(gotIt.map(forkInboxUpdateId), () => actions.acknowledgeTogether(gotIt));
    },
  };
  const labels = useInboxPickLabels();
  const showMenu = async (at: { x: number; y: number }) => {
    const api = readLocalApi();
    const plan = readPlan();
    const environmentId = plan.snooze[0]?.environmentId;
    if (!api) return;
    const presets = environmentId
      ? resolveSnoozePresets(new Date(), timestampFormat, environmentId, m)
      : [];
    const clicked = await settlePromise(() =>
      api.contextMenu.show(
        [
          ...(plan.snooze.length
            ? [
                {
                  id: "snooze",
                  label: labels.snooze(plan.snooze.length, true),
                  children: [
                    ...presets.map((preset) => ({
                      id: `snooze:${preset.id}`,
                      label: preset.label,
                      detail: preset.whenLabel,
                    })),
                    { id: "custom", label: labels.custom, separatorBefore: true },
                  ],
                },
              ]
            : []),
          ...(plan.dismiss.length
            ? [{ id: "dismiss", label: labels.dismiss(plan.dismiss.length, true) }]
            : []),
          ...(plan.gotIt.length
            ? [{ id: "gotIt", label: labels.gotIt(plan.gotIt.length, true) }]
            : []),
        ],
        at,
        "mouse",
      ),
    );
    if (clicked._tag !== "Success" || clicked.value === null) return;
    const id = clicked.value;
    if (id === "dismiss") return run.dismiss();
    if (id === "gotIt") return run.gotIt();
    if (id === "custom") {
      const choice = await requestCustomSnooze();
      return run.snooze(choice?.snoozedUntil ?? null);
    }
    if (environmentId && id.startsWith("snooze:")) {
      const preset = pickSnoozePreset(
        presets,
        id.slice("snooze:".length),
        timestampFormat,
        environmentId,
        m,
      );
      run.snooze(preset?.snoozedUntil ?? null);
    }
  };
  const order = useStableCallback(props.order);
  const openMenu = useStableCallback((event: MouseEvent) => {
    const { snooze, dismiss, gotIt, count } = readPlan();
    if (count < 2 || snooze.length + dismiss.length + gotIt.length === 0) return false;
    void showMenu({ x: event.clientX, y: event.clientY });
    return true;
  });

  const onEscape = useStableCallback((event: globalThis.KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    const { active, acted } = appAtomRegistry.get(inboxSelection.atom);
    if (!active && acted.size === 0) return;
    // A menu, or the box the user types in, closes first.
    if (isEditableFocused(event.target) || document.querySelector('[data-slot$="popup"]')) return;
    event.preventDefault();
    inboxSelection.end();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a window key listener for as long as the list is on screen
  useEffect(() => {
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [onEscape]);

  return {
    picking: { order, openMenu } satisfies Picking,
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (!isScopedSelectAllEvent(event) || isEditableFocused(event.target)) return;
      event.preventDefault();
      inboxSelection.all(order());
    },
    bar: <InboxSelectBar readPlan={readPlan} run={run} order={order} />,
  };
}

/** A count is on a button only where it leaves some of them out. */
function useInboxPickLabels() {
  const gt = useGT();
  return {
    snooze: (count: number, counted: boolean) =>
      counted ? gt`Snooze (${{ count }})` : gt({ context: "verb, snooze the thread" })`Snooze`,
    dismiss: (count: number, counted: boolean) =>
      counted ? gt`Dismiss (${{ count }})` : gt`Dismiss`,
    gotIt: (count: number, counted: boolean) => (counted ? gt`Got it (${{ count }})` : gt`Got it`),
    custom: gt`Custom…`,
  };
}

/** What is picked stays while an item is read, and ends with the page of the list. */
export function useInboxSelectionEnd() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the selection is shared, and what is picked in one place must not act in the next
  useEffect(() => inboxSelection.end, []);
}

/** What is picked, and what can be done to all of it. */
function InboxSelectBar(props: {
  readPlan: () => ReturnType<typeof planForkInboxSelection>;
  run: {
    snooze: (until: string | null) => void;
    dismiss: () => void;
    gotIt: () => void;
  };
  order: () => readonly string[];
}) {
  const { run } = props;
  const gt = useGT();
  const m = useMessages();
  const labels = useInboxPickLabels();
  const selection = useAtomValue(inboxSelection.atom);
  const errors = useAtomValue(inboxSession.stateAtom, (state) => state.errors);
  const { count, snooze, dismiss, gotIt, failed } = props.readPlan();
  if (!selection.active && failed === 0) return null;
  const order = props.order();
  const all = order.length > 0 && order.every((id) => isForkInboxPicked(selection, errors, id));
  return (
    <div
      role="toolbar"
      aria-label={gt`Selected requests`}
      className="flex shrink-0 flex-col gap-1.5 border-t px-3 py-2"
    >
      {failed > 0 && (
        <p role="status" className="px-1.5 text-xs text-destructive-foreground">
          {forkInboxFailedLabel(failed, m)}
        </p>
      )}
      <div className="flex items-center gap-1">
        <span
          role="status"
          className="min-w-0 truncate ps-1.5 pe-1 text-sm font-medium tabular-nums"
        >
          {gt`${{ count }} selected`}
        </span>
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={all}
          onClick={() => inboxSelection.all(order)}
        >
          {gt`Select all`}
        </Button>
        <span className="flex-1" />
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`End selection`}
          title={gt`End selection`}
          onClick={inboxSelection.end}
        >
          <XIcon />
        </Button>
      </div>
      {count > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 max-sm:[&_svg]:hidden">
          {snooze.length > 0 && (
            <SnoozeMenu
              endless
              size="sm"
              variant="outline"
              label={labels.snooze(snooze.length, snooze.length < count)}
              environmentId={snooze[0]!.environmentId}
              disabled={false}
              snooze={run.snooze}
            />
          )}
          {dismiss.length > 0 && (
            <Button size="sm" variant="outline" onClick={run.dismiss}>
              <XIcon />
              {labels.dismiss(dismiss.length, dismiss.length < count)}
            </Button>
          )}
          {gotIt.length > 0 && (
            <Button size="sm" variant="outline" onClick={run.gotIt}>
              <CheckIcon />
              {labels.gotIt(gotIt.length, gotIt.length < count)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
