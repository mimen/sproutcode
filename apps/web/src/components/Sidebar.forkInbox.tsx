import { countInboxByThread } from "@t3tools/client-runtime/state/fork-bots-section";
import { forkBotItemDueMs } from "@t3tools/contracts/forkBots";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { SunIcon } from "lucide-react";
import { useForkInbox } from "../state/forkInbox";
import { BotsSidebarItem } from "./bots/BotsSidebarItem";
import {
  InboxFolders,
  inboxFolderOn,
  useInboxPlace,
  useSidebarFolders,
} from "./inbox/InboxFolders";
import { useInboxDelivery } from "./inbox/inboxDelivery";
import { TASKS_FOLDER, TasksSidebarItem, useTasksPageKind } from "./tasks/TasksSidebarItem";
import { SidebarMenuButton, useSidebarMobile } from "./ui/sidebar";

/** What is open now, by bot thread. The Inbox page shows the same entries under the same count. */
export function useForkInboxCounts() {
  useInboxDelivery();
  const { open, nowMs } = useForkInbox();
  return countInboxByThread(
    open.map(({ environmentId, threadId, due }) => ({
      environmentId,
      threadId,
      due: due ? forkBotItemDueMs(due) : null,
    })),
    nowMs,
  );
}

/** Today, the folders of the Inbox, Tasks and Bots, above the threads they scroll with. */
export function SidebarInbox() {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const path = useLocation({ select: (location) => location.pathname });
  const inboxFolder = inboxFolderOn(useInboxPlace());
  const onTasks = useTasksPageKind() !== null;
  const folders = useSidebarFolders(onTasks ? TASKS_FOLDER : inboxFolder);
  const closeMobile = () => {
    if (isMobile) setOpenMobile(false);
  };
  return (
    <div data-testid="sidebar-folders" className="mb-3">
      <SidebarMenuButton
        isActive={path === "/bots/today"}
        render={<Link to="/bots/today" onClick={closeMobile} />}
      >
        <SunIcon aria-hidden />
        <span className="min-w-0 flex-1 truncate">{gt`Today`}</span>
      </SidebarMenuButton>
      <InboxFolders folders={folders} onNavigate={closeMobile} />
      <TasksSidebarItem folders={folders} onNavigate={closeMobile} />
      <BotsSidebarItem onNavigate={closeMobile} />
    </div>
  );
}
