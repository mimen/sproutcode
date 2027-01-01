import {
  type ForkInboxFolderId,
  forkInboxFolderOf,
  forkInboxFolders,
  forkInboxPlace,
  type ForkInboxPlace,
  forkInboxPlaceLabels,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { Link, useLocation } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { useForkInbox } from "../../state/forkInbox";
import { ForkRailBranch } from "../sidebar/ForkBotRail";
import { SidebarMenuButton } from "../ui/sidebar";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

const openSchema = Schema.Array(Schema.String);
/** What someone new to the folders starts with. More would push the threads off the screen. */
const FIRST_OPEN: readonly string[] = ["inbox"];

/** One folder of the sidebar: its own page, an arrow that alone folds it, and its parts on a line. */
export function SidebarFolder(props: {
  /** The row that opens the folder's page. It leaves room for the arrow at its end. */
  row: ReactNode;
  label: string;
  open: boolean;
  onFold: () => void;
  /** Its parts, each a row. */
  parts: readonly { readonly id: string; readonly row: ReactNode }[];
}) {
  const gt = useGT();
  const { open, label, parts } = props;
  return (
    <div>
      <div className="relative">
        {props.row}
        {parts.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? gt`Collapse ${{ name: label }}` : gt`Expand ${{ name: label }}`}
            onClick={props.onFold}
            className="absolute inset-y-0 end-0 flex w-8 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ChevronRightIcon aria-hidden className={cn("size-3.5", open && "rotate-90")} />
          </button>
        )}
      </div>
      {open && parts.length > 0 && (
        <ul aria-label={label}>
          {parts.map(({ id, row }, index) => (
            <li key={id} className="relative ps-5">
              {/* The line a group of threads has, in the same place. */}
              <span
                aria-hidden
                className="pointer-events-none absolute start-3 -top-px bottom-0 w-2 text-sidebar-foreground opacity-20"
              >
                <ForkRailBranch
                  last={index === parts.length - 1}
                  className="start-0"
                  elbowClassName="h-1/2 w-full"
                />
              </span>
              {row}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What is due today, the one thing a row says beside its name. */
export function SidebarToday({ count }: { count: number }) {
  const gt = useGT();
  return count > 0 ? (
    <span className="shrink-0 text-xs text-destructive-foreground tabular-nums">
      {gt`${{ count }} today`}
    </span>
  ) : null;
}

/**
 * Which folders are open. One opened with its arrow stays open on this device until it is folded. The
 * folder of the page in front is open as well, and closes again once the user goes elsewhere.
 */
export function useSidebarFolders(current: {
  readonly folder: string | null;
  /** Names the page. Folding its folder holds until another one is opened. */
  readonly page: string;
}) {
  const { folder, page } = current;
  const [kept, setKept] = useLocalStorage("t3code:sidebar:folders", FIRST_OPEN, openSchema);
  const [foldedOn, setFoldedOn] = useState<string | null>(null);
  if (foldedOn !== null && foldedOn !== page) setFoldedOn(null);
  const isOpen = (id: string) => kept.includes(id) || (id === folder && foldedOn !== page);
  return {
    isOpen,
    turn: (id: string) => {
      const opens = !isOpen(id);
      if (id === folder) setFoldedOn(opens ? null : page);
      setKept((folders) => [...folders.filter((other) => other !== id), ...(opens ? [id] : [])]);
    },
  };
}

function PlaceRow(props: {
  place: ForkInboxPlace;
  label: string;
  current: ForkInboxPlace | null;
  today: number;
  folder?: boolean;
  onNavigate: () => void;
}) {
  const { place } = props;
  return (
    <SidebarMenuButton
      isActive={place === props.current}
      className={props.folder ? "pe-8" : undefined}
      render={
        <Link
          to="/bots/questions"
          search={place === "inbox" ? {} : { place }}
          onClick={props.onNavigate}
        />
      }
    >
      <InboxPlaceIcon place={place} />
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      <SidebarToday count={props.today} />
    </SidebarMenuButton>
  );
}

/** The Inbox, Drafts and Reviews with their parts. */
export function InboxFolders({
  folders,
  onNavigate,
}: {
  folders: ReturnType<typeof useSidebarFolders>;
  onNavigate: () => void;
}) {
  const labels = forkInboxPlaceLabels(useMessages());
  const inbox = useForkInbox();
  const current = useInboxPlace();
  return forkInboxFolders(inbox, current).map(({ id, today, parts }) => {
    const open = folders.isOpen(id);
    return (
      <SidebarFolder
        key={id}
        label={labels[id]}
        open={open}
        onFold={() => folders.turn(id)}
        row={
          <PlaceRow
            folder
            place={id}
            label={labels[id]}
            current={current}
            // The Inbox holds more than its parts do. The others say it on the part, once open.
            today={open && id !== "inbox" ? partless(today, parts) : today}
            onNavigate={onNavigate}
          />
        }
        parts={parts.map((part) => ({
          id: part.id,
          row: (
            <PlaceRow
              place={part.id}
              label={labels[part.id]}
              current={current}
              today={part.today}
              onNavigate={onNavigate}
            />
          ),
        }))}
      />
    );
  });
}

/** What is due today in a folder and in none of its parts. */
const partless = (today: number, parts: readonly { readonly today: number }[]) =>
  today - parts.reduce((sum, part) => sum + part.today, 0);

/** The place on screen, or null on any other page. */
export const useInboxPlace = (): ForkInboxPlace | null =>
  useLocation({
    select: ({ pathname, search }) =>
      pathname === "/bots/questions"
        ? forkInboxPlace("item" in search ? undefined : (search as { place?: string }).place)
        : null,
  });

export const inboxFolderOn = (place: ForkInboxPlace | null): ForkInboxFolderId | null =>
  place && forkInboxFolderOf(place);
