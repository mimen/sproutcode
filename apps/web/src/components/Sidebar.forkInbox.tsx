import "../forkInbox.css";
import { countInboxByThread } from "@t3tools/client-runtime/state/fork-bots-section";
import { forkBotItemDueMs } from "@t3tools/contracts/forkBots";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { InboxIcon, SunIcon } from "lucide-react";
import { useForkInbox } from "../state/forkInbox";
import { BotsSidebarItem } from "./bots/BotsSidebarItem";
import { useInboxDelivery } from "./inbox/inboxDelivery";
import { TasksSidebarItem } from "./tasks/TasksSidebarItem";
import { Badge } from "./ui/badge";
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

export function SidebarInbox({ count }: { count: number }) {
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const path = useLocation({ select: (location) => location.pathname });
  const closeMobile = () => {
    if (isMobile) setOpenMobile(false);
  };
  return (
    <div className="mt-1">
      <SidebarMenuButton
        isActive={path === "/bots/today"}
        render={<Link to="/bots/today" onClick={closeMobile} />}
      >
        <SunIcon aria-hidden />
        <span className="min-w-0 flex-1 truncate">{gt`Today`}</span>
      </SidebarMenuButton>
      <TasksSidebarItem onNavigate={closeMobile} />
      <SidebarMenuButton
        isActive={path === "/bots/questions"}
        render={<Link to="/bots/questions" onClick={closeMobile} />}
      >
        <InboxIcon aria-hidden />
        <span className="min-w-0 flex-1 truncate">{gt({
          context: "sidebar bots section",
        })`Inbox`}</span>
        {count > 0 && (
          <Badge size="sm" variant="input">
            {count}
          </Badge>
        )}
      </SidebarMenuButton>
      <BotsSidebarItem onNavigate={closeMobile} />
    </div>
  );
}
