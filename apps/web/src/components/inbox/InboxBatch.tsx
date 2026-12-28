import {
  canBatchDismissEntries,
  canBatchSnoozeEntries,
  commonBatchDecisionOptions,
  describeBatchAskScope,
  evaluateBatchPullRequestShip,
  evaluatePullRequestShipGate,
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxPullRequestLiveState,
  type ForkInboxRequestBatch,
  type ForkInboxUpdateBatch,
  type ForkInboxUpdateEntry,
  requestBatchAskTargets,
  updateBatchAskTargets,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT } from "gt-react";
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  MessageSquareIcon,
  SendIcon,
  ThumbsDownIcon,
  XIcon,
} from "lucide-react";
import { type KeyboardEvent, type MouseEvent, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import type { useInboxBots } from "../../state/forkInbox";
import { SnoozeMenu } from "../chat/ForkInboxSnooze";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { InboxKindIcon } from "./InboxFacts";
import { InboxSource, InboxSourceIcon } from "./InboxSource";
import { gateReasonText } from "./useInboxBatchPullRequests";

type Bots = ReturnType<typeof useInboxBots>;

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40";

function BatchSourceIcons({ sources, bots }: { sources: readonly string[]; bots: Bots }) {
  const shown = sources.slice(0, 2);
  if (shown.length === 1) {
    return (
      <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">
        <InboxSourceIcon source={shown[0]!} bots={bots} className="size-3.5" />
      </span>
    );
  }
  return (
    <span className="flex h-5 shrink-0 items-center -space-x-1 text-muted-foreground">
      {shown.map((source) => (
        <span
          key={source}
          className="flex size-4 items-center justify-center rounded-full bg-background ring-1 ring-border"
        >
          <InboxSourceIcon source={source} bots={bots} className="size-3" />
        </span>
      ))}
    </span>
  );
}

/** Collapsed/expanded batch disclosure row with tri-state Select all when expanded. */
export function InboxBatchHeader(props: {
  batch: ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch;
  bots: Bots;
  open: boolean;
  selectAllState: "none" | "some" | "all";
  selectedCount: number;
  onToggleOpen: () => void;
  onToggleSelectAll: () => void;
}) {
  const { batch, bots, open, selectAllState } = props;
  const gt = useGT();
  const count = batch.kind === "updates" ? batch.updates.length : batch.entries.length;
  const firstTitle =
    batch.kind === "updates" ? (batch.updates[0]?.text ?? "") : (batch.entries[0]?.title ?? "");
  const remaining = Math.max(0, count - 1);
  const label =
    batch.sources.length === 1
      ? bots.name(batch.sources[0]!)
      : batch.kind === "pr"
        ? gt`Pull requests`
        : gt`Good to know`;

  const onHeaderKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight" && !open) {
      event.preventDefault();
      props.onToggleOpen();
    } else if (event.key === "ArrowLeft" && open) {
      event.preventDefault();
      props.onToggleOpen();
    }
  };

  return (
    <div
      data-inbox-batch-header={batch.id}
      className={cn(
        "flex w-full items-center gap-1 rounded-lg px-2 py-1.5",
        open ? "bg-accent/35" : "hover:bg-accent/50",
      )}
    >
      <button
        type="button"
        data-inbox-line
        aria-expanded={open}
        onClick={props.onToggleOpen}
        onKeyDown={onHeaderKeyDown}
        className={cn(
          FOCUS,
          "flex min-w-0 flex-1 items-start gap-2 rounded-md px-0.5 py-0.5 text-start text-sm",
        )}
      >
        <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">
          {open ? (
            <ChevronDownIcon aria-hidden className="size-3.5" />
          ) : (
            <ChevronRightIcon aria-hidden className="size-3.5" />
          )}
        </span>
        <BatchSourceIcons sources={batch.sources} bots={bots} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span dir="auto" className="truncate font-medium">
              {label}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{count}</span>
          </span>
          {!open && firstTitle && (
            <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <span dir="auto" className="min-w-0 flex-1 truncate">
                {firstTitle}
              </span>
              {remaining > 0 && <span className="shrink-0 tabular-nums">+{remaining}</span>}
            </span>
          )}
        </span>
      </button>
      {open && (
        <label
          className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={(event) => event.stopPropagation()}
        >
          <Checkbox
            aria-label={gt`Select all in ${{ label }}`}
            checked={selectAllState === "all"}
            indeterminate={selectAllState === "some"}
            onCheckedChange={() => props.onToggleSelectAll()}
          />
          <span>{gt`Select all`}</span>
        </label>
      )}
    </div>
  );
}

/** One checkable entry row inside an expanded decision or PR batch. */
export function InboxBatchEntryRow(props: {
  entry: ForkInboxEntry;
  batchKind: "decision" | "pr";
  bots: Bots;
  checked: boolean;
  selected: boolean;
  closed?: boolean | undefined;
  prLive?: ForkInboxPullRequestLiveState | undefined;
  onToggleCheck: () => void;
  onSelect: (entry: ForkInboxEntry) => void;
  onContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { entry, batchKind, checked, selected, closed } = props;
  const gt = useGT();
  const pr = entry.batchPullRequest;
  const gate = batchKind === "pr" ? evaluatePullRequestShipGate(props.prLive) : null;

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " ") {
      event.preventDefault();
      if (!closed) props.onToggleCheck();
    } else if (event.key === "Enter") {
      event.preventDefault();
      props.onSelect(entry);
    }
  };

  return (
    <div
      data-inbox-batch-row={forkInboxEntryId(entry)}
      data-checked={checked || undefined}
      className={cn(
        "ms-4 flex items-start gap-1.5 rounded-lg px-1.5 py-0.5 transition-colors",
        checked && !selected && "bg-primary/6",
        selected &&
          "bg-primary/10 ring-1 ring-primary/20 ring-inset dark:bg-primary/20 dark:ring-primary/40",
        closed && "opacity-60",
      )}
    >
      <span
        className="flex h-8 w-7 shrink-0 items-center justify-center"
        onClick={(event) => event.stopPropagation()}
      >
        <Checkbox
          aria-label={gt`Select ${{ title: entry.title }}`}
          checked={checked}
          disabled={closed === true}
          onCheckedChange={() => props.onToggleCheck()}
        />
      </span>
      <button
        type="button"
        data-inbox-line
        aria-current={selected || undefined}
        onClick={() => props.onSelect(entry)}
        onKeyDown={onKeyDown}
        onContextMenu={
          closed || !props.onContextMenu ? undefined : (event) => props.onContextMenu!(entry, event)
        }
        className={cn(
          FOCUS,
          "flex min-w-0 flex-1 items-start gap-2 rounded-md px-1.5 py-1 text-start text-sm hover:bg-accent/40",
        )}
      >
        <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">
          {batchKind === "pr" ? (
            <PullRequestGlyph.pullRequest aria-hidden className="size-3.5" />
          ) : (
            <InboxKindIcon category={entry.category} via={entry.via} />
          )}
        </span>
        <span className="min-w-0 flex-1">
          {batchKind === "pr" && pr ? (
            <span className="flex items-center gap-1.5">
              <code className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-2xs text-muted-foreground">
                {`${pr.repository}#${pr.number}`}
              </code>
              <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
                {entry.title}
              </span>
            </span>
          ) : (
            <span dir="auto" className="line-clamp-1 block font-medium wrap-anywhere">
              {entry.title}
            </span>
          )}
          <span className="mt-0.5 flex h-4 items-center gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1">
              <InboxSource source={forkInboxBotKey(entry)} bots={props.bots} />
            </span>
            {gate && (
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1",
                  gate.ok ? "text-success-foreground" : "text-muted-foreground",
                )}
              >
                {gate.ok ? (
                  <>
                    <CheckCircle2Icon aria-hidden className="size-3" />
                    {gt`Ready`}
                  </>
                ) : (
                  gateReasonText(gate.code, gt)
                )}
              </span>
            )}
          </span>
        </span>
      </button>
    </div>
  );
}

/** One checkable update row inside an expanded Good to know updates batch. */
export function InboxBatchUpdateRow(props: {
  update: ForkInboxUpdateEntry;
  bots: Bots;
  checked: boolean;
  selected: boolean;
  closed?: boolean | undefined;
  onToggleCheck: () => void;
  onSelect: (update: ForkInboxUpdateEntry) => void;
  onContextMenu?:
    | ((update: ForkInboxUpdateEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { update, checked, selected, closed } = props;
  const gt = useGT();

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " ") {
      event.preventDefault();
      if (!closed) props.onToggleCheck();
    } else if (event.key === "Enter") {
      event.preventDefault();
      props.onSelect(update);
    }
  };

  return (
    <div
      data-inbox-batch-update-row={update.id}
      data-checked={checked || undefined}
      className={cn(
        "ms-4 flex items-start gap-1.5 rounded-lg px-1.5 py-0.5 transition-colors",
        checked && !selected && "bg-primary/6",
        selected &&
          "bg-primary/10 ring-1 ring-primary/20 ring-inset dark:bg-primary/20 dark:ring-primary/40",
        closed && "opacity-60",
      )}
    >
      <span
        className="flex h-8 w-7 shrink-0 items-center justify-center"
        onClick={(event) => event.stopPropagation()}
      >
        <Checkbox
          aria-label={gt`Select ${{ title: update.text }}`}
          checked={checked}
          disabled={closed === true}
          onCheckedChange={() => props.onToggleCheck()}
        />
      </span>
      <button
        type="button"
        data-inbox-line
        aria-current={selected || undefined}
        onClick={() => props.onSelect(update)}
        onKeyDown={onKeyDown}
        onContextMenu={
          closed || !props.onContextMenu
            ? undefined
            : (event) => props.onContextMenu!(update, event)
        }
        className={cn(
          FOCUS,
          "flex min-w-0 flex-1 items-start gap-2 rounded-md px-1.5 py-1 text-start text-sm hover:bg-accent/40",
        )}
      >
        <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">
          <InboxSourceIcon source={forkInboxBotKey(update)} bots={props.bots} />
        </span>
        <span className="min-w-0 flex-1">
          <span dir="auto" className="line-clamp-2 block wrap-anywhere">
            {update.text}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {props.bots.name(forkInboxBotKey(update))}
          </span>
        </span>
      </button>
    </div>
  );
}

export interface InboxBatchAskDraft {
  readonly open: boolean;
  readonly text: string;
  /** Selection scope signature when draft was started/confirmed, to reconfirm if selection changes. */
  readonly scopeSignature: string | null;
}

/**
 * Sticky batch action bar docked below the active expanded batch when 1+ items are checked.
 * Swaps cleanly into the shared one-line `Ask` batch-prompt bar.
 */
export function InboxBatchBar(props: {
  batch: ForkInboxRequestBatch<ForkInboxEntry> | ForkInboxUpdateBatch;
  selectedEntries: readonly ForkInboxEntry[];
  selectedUpdates: readonly ForkInboxUpdateEntry[];
  bots: Bots;
  nowMs: number;
  prLiveByEntryId: ReadonlyMap<string, ForkInboxPullRequestLiveState>;
  askDraft: InboxBatchAskDraft;
  onAskDraftChange: (draft: InboxBatchAskDraft) => void;
  onClear: () => void;
  onAnswer: (optionLabel: string) => void;
  onShipPullRequests: (shipLabel: string) => void;
  onSnooze: (snoozedUntil: string) => void;
  onDismiss: () => void;
  onMarkUpdatesRead: () => void;
  onUpdatesLess: () => void;
  onAskSubmit: (text: string) => void;
}) {
  const { batch, selectedEntries, selectedUpdates, bots, nowMs, askDraft } = props;
  const gt = useGT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [scopeConfirmedSig, setScopeConfirmedSig] = useState<string | null>(null);

  const totalCount = batch.kind === "updates" ? batch.updates.length : batch.entries.length;
  const selectedCount = batch.kind === "updates" ? selectedUpdates.length : selectedEntries.length;
  if (selectedCount === 0) return null;

  const askTargets =
    batch.kind === "updates"
      ? updateBatchAskTargets(selectedUpdates)
      : requestBatchAskTargets(selectedEntries);
  const askScope = describeBatchAskScope(askTargets);
  const scopeChanged =
    askDraft.open &&
    askDraft.text.trim().length > 0 &&
    askDraft.scopeSignature !== null &&
    askDraft.scopeSignature !== askScope.signature &&
    scopeConfirmedSig !== askScope.signature;

  const askPlaceholder =
    askScope.botKeys.length === 1
      ? gt`Ask ${{ bot: bots.name(askScope.botKeys[0]!) }}`
      : gt`Ask selected`;
  const sendLabel = askScope.isSingleThread
    ? gt`Send to ${{ count: String(askScope.count) }}`
    : gt`Send to ${{ count: String(askScope.count) }} separately`;

  if (askDraft.open) {
    const submit = () => {
      const trimmed = askDraft.text.trim();
      if (!trimmed) return;
      if (scopeChanged) {
        setScopeConfirmedSig(askScope.signature);
        props.onAskDraftChange({
          ...askDraft,
          scopeSignature: askScope.signature,
        });
        return;
      }
      props.onAskSubmit(trimmed);
    };

    return (
      <div
        data-testid="inbox-batch-bar"
        data-mode="ask"
        className="mx-2 mb-2 shrink-0 rounded-xl border bg-card p-2 shadow-sm"
      >
        {scopeChanged && (
          <p role="status" className="mb-1.5 text-xs text-warning-foreground">
            {gt`Selection changed (${{ count: String(askScope.count) }} selected). Confirm to send.`}
          </p>
        )}
        <div className="flex items-center gap-1.5">
          <Input
            ref={inputRef}
            autoFocus
            size="sm"
            aria-label={askPlaceholder}
            placeholder={askPlaceholder}
            value={askDraft.text}
            onChange={(event) => {
              const nextText = event.target.value;
              props.onAskDraftChange({
                open: true,
                text: nextText,
                scopeSignature: askDraft.scopeSignature ?? askScope.signature,
              });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              } else if (event.key === "Escape") {
                event.preventDefault();
                props.onAskDraftChange({ ...askDraft, open: false });
              }
            }}
            className="min-w-0 flex-1"
          />
          <Button size="xs" disabled={askDraft.text.trim().length === 0} onClick={submit}>
            <SendIcon />
            {scopeChanged ? gt`Confirm & ${{ label: sendLabel }}` : sendLabel}
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-muted"
            aria-label={gt`Close ask bar`}
            onClick={() => props.onAskDraftChange({ ...askDraft, open: false })}
          >
            <XIcon />
          </Button>
        </div>
      </div>
    );
  }

  const allSelected = selectedCount === totalCount;
  const commonOptions =
    batch.kind === "decision" ? commonBatchDecisionOptions(selectedEntries) : [];
  const primaryOption = commonOptions[0] ?? null;
  const extraOptions = commonOptions.slice(1);
  const prShip =
    batch.kind === "pr"
      ? evaluateBatchPullRequestShip(selectedEntries, props.prLiveByEntryId)
      : null;
  const canDismiss = batch.kind !== "updates" && canBatchDismissEntries(selectedEntries);
  const canSnooze = batch.kind !== "updates" && canBatchSnoozeEntries(selectedEntries, nowMs);
  const firstEnv = selectedEntries[0]?.environmentId;

  const formatOptionAction = (option: string) =>
    allSelected
      ? gt`${{ option }} all ${{ count: String(totalCount) }}`
      : gt`${{ option }} ${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }}`;

  return (
    <div
      data-testid="inbox-batch-bar"
      data-mode="actions"
      className="mx-2 mb-2 flex shrink-0 flex-wrap items-center gap-1.5 rounded-xl border bg-card px-2.5 py-2 shadow-sm"
    >
      {batch.kind === "decision" && primaryOption && (
        <Button size="xs" onClick={() => props.onAnswer(primaryOption)}>
          {formatOptionAction(primaryOption)}
        </Button>
      )}
      {batch.kind === "pr" && prShip?.allowed && (
        <Button size="xs" onClick={() => props.onShipPullRequests(prShip.shipLabel)}>
          {allSelected
            ? gt`Ship all ${{ count: String(totalCount) }}`
            : gt`Ship ${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }}`}
        </Button>
      )}
      {batch.kind === "pr" && prShip && !prShip.allowed && (
        <span className="text-xs text-muted-foreground" data-testid="inbox-batch-ship-blocked">
          {gateReasonText(prShip.code, gt)}
        </span>
      )}
      {batch.kind === "updates" && (
        <>
          <Button size="xs" onClick={props.onMarkUpdatesRead}>
            {allSelected
              ? gt`Got it, all ${{ count: String(totalCount) }}`
              : gt`Got it (${{ selected: String(selectedCount) }} of ${{ total: String(totalCount) }})`}
          </Button>
          <Button size="xs" variant="outline" onClick={props.onUpdatesLess}>
            <ThumbsDownIcon />
            {gt`Less like this`}
          </Button>
        </>
      )}
      {canSnooze && firstEnv && (
        <SnoozeMenu
          compact
          environmentId={firstEnv}
          disabled={false}
          snooze={(until) => {
            if (until) props.onSnooze(until);
          }}
        />
      )}
      <Button
        size="xs"
        variant="outline"
        onClick={() =>
          props.onAskDraftChange({
            open: true,
            text: askDraft.text,
            scopeSignature: askDraft.scopeSignature ?? askScope.signature,
          })
        }
      >
        <MessageSquareIcon />
        {gt`Ask`}
      </Button>
      {(canDismiss || extraOptions.length > 0) && (
        <Menu>
          <MenuTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`More batch actions`}
                title={gt`More batch actions`}
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            {extraOptions.map((option) => (
              <MenuItem key={option} onClick={() => props.onAnswer(option)}>
                {formatOptionAction(option)}
              </MenuItem>
            ))}
            {canDismiss && (
              <MenuItem onClick={props.onDismiss}>
                <XIcon />
                {gt`Dismiss`}
              </MenuItem>
            )}
          </MenuPopup>
        </Menu>
      )}
      <div className="flex-1" />
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={gt`Clear selection`}
        onClick={props.onClear}
      >
        <XIcon />
      </Button>
    </div>
  );
}
