// fork: agent-messages. Which messages the thread shows, in its header.
import {
  type ForkAgentFilter as Filter,
  type ForkAgentMessage,
  forkAgentPeers,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { ChevronDownIcon, ListFilterIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItemDetail,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { ForkAgentIcon, ForkAgentName } from "./ForkAgentIdentity";
import { setForkAgentFilter } from "./forkAgentView";

/** The menu's value for all agents; one agent's key follows it. */
const AGENTS = "agents:";

const readChoice = (value: string): Filter =>
  value.startsWith(AGENTS)
    ? { show: "agents", only: value === AGENTS ? null : value.slice(AGENTS.length + 1) }
    : { show: value === "me" ? "me" : "everything" };

const valueOf = (filter: Filter) =>
  filter.show !== "agents"
    ? filter.show
    : filter.only === null
      ? AGENTS
      : `${AGENTS}=${filter.only}`;

const TAB =
  "flex h-8 min-w-0 cursor-pointer items-center gap-1 rounded-md text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const ACTIVE = "font-medium text-foreground";
const INACTIVE = "text-muted-foreground hover:text-foreground";

/** Text tabs where there is room, one menu where there is not. */
export function ForkAgentFilter(props: {
  readonly threadKey: string;
  readonly environmentId: EnvironmentId;
  readonly filter: Filter;
  readonly messages: ReadonlyArray<ForkAgentMessage>;
  readonly isNarrow: boolean;
}) {
  const gt = useGT();
  const { filter, messages, environmentId } = props;
  const agents = forkAgentPeers(messages);
  const only =
    filter.show === "agents"
      ? agents.find(({ peer }) => peer.key === filter.only)?.peer
      : undefined;
  const labels = {
    everything: gt({ context: "shows all messages of a thread" })`Everything`,
    me: gt({ context: "shows only the user's own exchange with the agent" })`Just me`,
    agents: gt({ context: "shows only what agents send each other" })`Agents`,
  };
  const choose = (value: string) => setForkAgentFilter(props.threadKey, readChoice(value));
  const agentItems = agents.map(({ peer, count }) => (
    <MenuRadioItem key={peer.key} value={`${AGENTS}=${peer.key}`} closeOnClick>
      <span className="flex min-w-0 items-center gap-2">
        <ForkAgentIcon threadRef={peer.ref} />
        <span className="truncate">
          <ForkAgentName peer={peer} environmentId={environmentId} />
        </span>
        <MenuItemDetail>{count}</MenuItemDetail>
      </span>
    </MenuRadioItem>
  ));
  const chosen = (
    <>
      {only ? <ForkAgentIcon threadRef={only.ref} /> : null}
      <span className="truncate">
        {only ? <ForkAgentName peer={only} environmentId={environmentId} /> : labels[filter.show]}
      </span>
      <ChevronDownIcon aria-hidden className="size-3.5 shrink-0" />
    </>
  );
  if (props.isNarrow)
    return (
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              className={cn(TAB, filter.show === "everything" ? INACTIVE : ACTIVE, "max-w-36")}
              aria-label={gt`Show messages: ${{ filter: labels[filter.show] }}`}
            />
          }
        >
          {filter.show === "everything" ? (
            <ListFilterIcon aria-hidden className="size-4" />
          ) : (
            chosen
          )}
        </MenuTrigger>
        <MenuPopup align="end" className="w-72">
          <MenuRadioGroup value={valueOf(filter)} onValueChange={choose}>
            <MenuRadioItem value="everything" closeOnClick>
              {labels.everything}
            </MenuRadioItem>
            <MenuRadioItem value="me" closeOnClick>
              {labels.me}
            </MenuRadioItem>
            <MenuRadioItem value={AGENTS} closeOnClick>
              <span className="flex items-center">
                {labels.agents}
                <MenuItemDetail>{messages.length}</MenuItemDetail>
              </span>
            </MenuRadioItem>
            <MenuSeparator />
            <MenuGroup>
              <MenuGroupLabel>{gt`One agent`}</MenuGroupLabel>
              {agentItems}
            </MenuGroup>
          </MenuRadioGroup>
        </MenuPopup>
      </Menu>
    );
  return (
    <div
      role="group"
      aria-label={gt`Show messages`}
      className="flex shrink-0 items-center gap-4"
      data-fork-agent-filter
    >
      {(["everything", "me"] as const).map((show) => (
        <button
          key={show}
          type="button"
          aria-pressed={filter.show === show}
          className={cn(TAB, filter.show === show ? ACTIVE : INACTIVE)}
          onClick={() => choose(show)}
        >
          {labels[show]}
        </button>
      ))}
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              className={cn(TAB, filter.show === "agents" ? ACTIVE : INACTIVE, "max-w-60")}
            />
          }
        >
          {filter.show === "agents" ? (
            chosen
          ) : (
            <>
              {labels.agents}
              <ChevronDownIcon aria-hidden className="size-3.5 shrink-0" />
            </>
          )}
        </MenuTrigger>
        <MenuPopup align="end" className="w-80">
          <MenuRadioGroup value={valueOf(filter)} onValueChange={choose}>
            <MenuRadioItem value={AGENTS} closeOnClick>
              <span className="flex items-center">
                {gt`All agents`}
                <MenuItemDetail>{messages.length}</MenuItemDetail>
              </span>
            </MenuRadioItem>
            <MenuSeparator />
            {agentItems}
          </MenuRadioGroup>
        </MenuPopup>
      </Menu>
    </div>
  );
}
