import {
  forkInboxBotKey,
  type ForkInboxEntry,
  type ForkInboxHistoryEntry,
  forkInboxKeyThread,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowLeftIcon, ArrowUpRightIcon } from "lucide-react";
import { createContext, type ReactNode, type UIEvent, use, useState } from "react";

import { isElectron } from "../../env";
import { cn } from "../../lib/utils";
import { inboxThreadRef, type useInboxBots, useInboxProject } from "../../state/forkInbox";
import { buildThreadRouteParams } from "../../threadRoutes";
import { ProjectFavicon } from "../ProjectFavicon";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { InboxSourceIcon } from "./InboxSource";
import { UndoStatus } from "./InboxUndo";

type Bots = ReturnType<typeof useInboxBots>;

/**
 * Where an open item is drawn. `page` is the whole window beside the sidebar, `column` stands next
 * to the list, and `inside` has another header above it, as on Today.
 */
const InboxReaderPlace = createContext<"page" | "column" | "inside">("inside");
export function InboxReaderColumn(props: { alone: boolean; children: ReactNode }) {
  return (
    <InboxReaderPlace value={props.alone ? "page" : "column"}>{props.children}</InboxReaderPlace>
  );
}

export const CRUMB_LINK =
  "-mx-1.5 inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Beside the title a narrow header first drops the project, then the whole source. */
const PROJECT_ROOM = "hidden @xl/reader:flex";
const SOURCE_ROOM = "hidden @md/reader:flex";

export function InboxCrumbSlash({ className = "" }: { className?: string | undefined }) {
  return (
    <WorkspaceBreadcrumbSeparator className={className}>
      <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
    </WorkspaceBreadcrumbSeparator>
  );
}

function ProjectCrumb({ source, titled }: { source: string; titled: boolean }) {
  const project = useInboxProject(source);
  if (!project) return null;
  const room = titled ? PROJECT_ROOM : undefined;
  return (
    <>
      <WorkspaceBreadcrumbItem className={cn("shrink", room)}>
        <Link
          to="/projects/$projectKey"
          params={{ projectKey: project.key }}
          className={CRUMB_LINK}
        >
          <ProjectFavicon project={project.project} className="size-3.5" />
          <WorkspaceBreadcrumbText>{project.label}</WorkspaceBreadcrumbText>
        </Link>
      </WorkspaceBreadcrumbItem>
      <InboxCrumbSlash className={room} />
    </>
  );
}

/** Where an item comes from: its bot, or its project and thread. Each part opens what it names. */
export function InboxSourceCrumbs(props: {
  entry: Pick<
    ForkInboxEntry | ForkInboxHistoryEntry | ForkInboxBriefingEntry,
    "environmentId" | "threadId" | "botId"
  >;
  bots: Bots;
  /** Nothing follows, so an arrow says that this leads somewhere. */
  last: boolean;
  /** The title stands beside it. */
  titled: boolean;
}) {
  const { entry, bots, last, titled } = props;
  const gt = useGT();
  const source = forkInboxBotKey(entry);
  const isThread = forkInboxKeyThread(source) !== null;
  return (
    <>
      {isThread && <ProjectCrumb source={source} titled={titled} />}
      <WorkspaceBreadcrumbItem
        className={cn("shrink", !last && "max-w-1/2", titled && SOURCE_ROOM)}
      >
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(inboxThreadRef(entry))}
          title={gt`Open thread`}
          className={CRUMB_LINK}
        >
          {!isThread && <InboxSourceIcon source={source} bots={bots} />}
          <WorkspaceBreadcrumbText dir="auto">{bots.name(source)}</WorkspaceBreadcrumbText>
          {last && <ArrowUpRightIcon aria-hidden className="size-3 shrink-0" />}
        </Link>
      </WorkspaceBreadcrumbItem>
    </>
  );
}

/** Whether the title in the text has scrolled out of sight, for the header to take it over. */
export function useTitleScrolledAway() {
  const [away, setAway] = useState(false);
  return {
    away,
    onScrollCapture: (event: UIEvent<HTMLElement>) => {
      const title = event.currentTarget.querySelector("[data-inbox-title]");
      if (!title) return;
      const top = event.currentTarget.getBoundingClientRect().top;
      setAway(title.getBoundingClientRect().bottom <= top + 8);
    },
  };
}

/** The top of the reading side, made of the thread header's own breadcrumb. */
export function InboxReaderTop(props: {
  onBack?: (() => void) | undefined;
  crumbs?: ReactNode;
  /** Beside the crumbs, once it cannot be read below. */
  title?: string | null;
  /** What it is and when it is due. */
  facts?: ReactNode;
  actions?: ReactNode;
  /** What is under it takes the whole width rather than the reading lane. */
  wide?: boolean;
}) {
  const { onBack, crumbs, title } = props;
  const gt = useGT();
  const place = use(InboxReaderPlace);
  // The header lines up with what is read under it.
  const lane = !props.wide && "mx-auto max-w-[46rem]";
  const content = (
    <div
      className={cn(
        "flex h-full w-full min-w-0 items-center gap-4",
        lane,
        // Alone on the page the header itself makes room, for the window's own buttons too.
        place !== "page" && (props.wide ? "px-5" : "px-6"),
      )}
    >
      {onBack && (
        <span className="-ms-1.5 -me-2 flex shrink-0">
          <Button size="icon-sm" variant="ghost" aria-label={gt`Back`} onClick={onBack}>
            <ArrowLeftIcon />
          </Button>
        </span>
      )}
      <WorkspaceBreadcrumb
        ariaLabel={gt`Where this comes from`}
        className="-ms-1.5 flex-1 overflow-clip ps-1.5 [overflow-clip-margin:2px]"
      >
        {crumbs}
        {title && (
          <>
            {crumbs && <InboxCrumbSlash className={SOURCE_ROOM} />}
            <WorkspaceBreadcrumbItem
              current
              className="min-w-10 flex-1 transition-[opacity,translate] duration-150 ease-out motion-safe:starting:translate-y-1 motion-safe:starting:opacity-0"
            >
              <SharedTooltipTrigger
                render={<h2 dir="auto" className="min-w-0" />}
                label={<div dir="auto">{title}</div>}
              >
                <WorkspaceBreadcrumbText>{title}</WorkspaceBreadcrumbText>
              </SharedTooltipTrigger>
            </WorkspaceBreadcrumbItem>
          </>
        )}
      </WorkspaceBreadcrumb>
      {props.facts && (
        <div className="flex shrink-0 items-center gap-4 text-xs text-muted-foreground empty:hidden">
          {props.facts}
        </div>
      )}
      {props.actions && (
        <div className="-me-1.5 flex shrink-0 items-center gap-0.5">{props.actions}</div>
      )}
    </div>
  );
  if (place === "inside")
    return <div className="@container/reader flex h-13 shrink-0">{content}</div>;
  return (
    <WorkspacePageHeader
      electron={isElectron}
      // Beside the list, that is where the window's own buttons are.
      className={cn("@container/reader", place === "column" && "pr-0 pl-0!")}
    >
      {content}
    </WorkspacePageHeader>
  );
}

/** What can be undone, by the reply box. Today says it in its own header. */
export function InboxReaderUndo(props: { reading?: ForkInboxBriefingEntry | null }) {
  const place = use(InboxReaderPlace);
  if (place === "inside") return null;
  return (
    <div className="pb-2 empty:hidden">
      <UndoStatus
        keys
        reading={props.reading ?? null}
        together={place === "column" ? false : undefined}
      />
    </div>
  );
}

/** The reading side with nothing to read. Its top still moves the window. */
export function InboxReaderBlank(props: { children?: ReactNode }) {
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <InboxReaderTop />
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-6">
        {props.children}
      </div>
      <div className="flex shrink-0 justify-center px-6 pb-4">
        <InboxReaderUndo />
      </div>
    </section>
  );
}
