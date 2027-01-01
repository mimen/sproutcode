import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  limitSwitchChoices,
  limitSwitchTurn,
  type LimitSwitch,
} from "@t3tools/client-runtime/state/fork-limit-switch";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ModelListSource } from "@t3tools/shared/listedModels";
import {
  CHATGPT_USAGE_LIMIT_CODE,
  CHATGPT_WORKSPACE_USAGE_LIMIT_CODE,
} from "@t3tools/shared/usageLimits";
import { ChevronDownIcon, ClockIcon, MoonIcon, AlarmClockIcon } from "lucide-react";
import { msg, useGT, useMessages } from "gt-react";
import { createContext, useContext, useState, type ReactNode } from "react";

import { newMessageId } from "~/lib/utils";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useNowMs } from "../../state/forkTaskPlan";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { Group, GroupSeparator } from "../ui/group";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../ui/menu";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { toastManager } from "../ui/toast";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

/** fork: limit-switch. Continues a thread that hit its usage limit on a model that has room. */
export interface ForkLimitSwitchProps {
  readonly thread: EnvironmentThreadShell;
  readonly source: ModelListSource;
}

function ForkLimitSwitch(props: ForkLimitSwitchProps & { readonly actions: ReactNode }) {
  const { thread } = props;
  const gt = useGT();
  const m = useMessages();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const { actions } = props;
  const [pending, setPending] = useState<LimitSwitch | null>(null);
  const { choices, recommended } = limitSwitchChoices(
    thread.modelSelection,
    props.source,
    useNowMs(),
    thread.projectId,
  );
  if (!recommended || thread.settledOverride === "settled") return actions;
  const onClick = async (offer: LimitSwitch) => {
    setPending(offer);
    const result = await startTurn({
      environmentId: thread.environmentId,
      input: limitSwitchTurn(thread, offer.selection, newMessageId()),
    });
    if (result._tag === "Success") {
      // An earlier pick kept in the draft would send the next message back to the limited model.
      // The new run takes this notice away.
      useComposerDraftStore
        .getState()
        .setModelSelection(scopeThreadRef(thread.environmentId, thread.id), offer.selection);
      return;
    }
    setPending(null);
    toastManager.add({
      type: "error",
      title: m(msg("Could not switch models")),
      description:
        thrownErrorMessage(squashAtomCommandFailure(result), m) ?? m(msg("An error occurred.")),
    });
  };
  return (
    <span className="flex max-w-full flex-wrap items-center gap-1.5 px-1 py-1">
      <Group className="max-w-full @max-[430px]:grow">
        <Button
          size="sm"
          className="min-w-0 shrink grow"
          disabled={!!pending}
          onClick={() => void onClick(recommended)}
        >
          <span className="truncate">
            {pending
              ? gt`Switching to ${{ model: pending.name }}…`
              : gt`Continue on ${{ model: recommended.name }}`}
          </span>
        </Button>
        {choices.length > 1 && (
          <>
            <GroupSeparator />
            <Menu>
              <MenuTrigger
                disabled={!!pending}
                aria-label={gt`Choose another model`}
                render={<Button size="icon-sm" />}
              >
                <ChevronDownIcon />
              </MenuTrigger>
              <MenuPopup side="top" align="end" className="min-w-64">
                {choices.map((choice) => (
                  <MenuItem key={choice.key} onClick={() => void onClick(choice)}>
                    <ProviderInstanceIcon
                      driverKind={choice.provider.driver}
                      displayName={choice.provider.displayName ?? choice.provider.instanceId}
                      acpRegistryIconUrl={choice.provider.iconUrl}
                      size="compact"
                    />
                    <span className="truncate">{choice.modelName}</span>
                    {choice === recommended && (
                      <span className="ms-auto ps-3 text-xs text-muted-foreground">{gt`Recommended`}</span>
                    )}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          </>
        )}
      </Group>
      <CompactRecovery value={pending ? "disabled" : "menu"}>{actions}</CompactRecovery>
    </span>
  );
}

const CompactRecovery = createContext<"menu" | "disabled" | null>(null);
export const useForkRecoveryMenu = () => useContext(CompactRecovery);

export function ForkRecoveryMenu({
  scheduled,
  snoozed,
  resetPassed,
  pending,
  toggle,
}: {
  scheduled: boolean | undefined;
  snoozed: boolean;
  resetPassed: boolean;
  pending: boolean;
  toggle: (action: "resume" | "snooze") => Promise<void>;
}) {
  const gt = useGT();
  const switching = useForkRecoveryMenu() === "disabled";
  return (
    <Menu>
      <MenuTrigger
        disabled={pending || switching}
        render={<Button size="sm" variant="ghost-muted" />}
      >
        <ClockIcon className="size-3.5" />
        {scheduled || snoozed || resetPassed ? gt`Options` : gt`Later`}
      </MenuTrigger>
      <MenuPopup side="top" align="end">
        <MenuItem onClick={() => void toggle("resume")}>
          <AlarmClockIcon />
          {scheduled ? gt`Cancel auto-resume` : resetPassed ? gt`Resume now` : gt`Resume at reset`}
        </MenuItem>
        <MenuItem disabled={!snoozed && resetPassed} onClick={() => void toggle("snooze")}>
          <MoonIcon />
          {snoozed ? gt`Wake now` : gt`Snooze until reset`}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/** Keep the time attached to the title even when the stack hides descriptions. */
export const withForkLimitSwitch = (
  item: ComposerBannerStackItem,
  offer: ForkLimitSwitchProps,
  { resetAt, errorCode }: { resetAt: string | null; errorCode: string | null },
): ComposerBannerStackItem => {
  const workspace = errorCode === CHATGPT_WORKSPACE_USAGE_LIMIT_CODE;
  return {
    ...item,
    icon: (
      <span
        className={
          workspace || errorCode === CHATGPT_USAGE_LIMIT_CODE
            ? "mt-1 text-foreground [&>svg]:size-4"
            : "mt-1 text-warning-foreground [&>svg]:size-4"
        }
      >
        {item.icon}
      </span>
    ),
    title: (
      <span className="flex flex-col gap-0.5 py-1 text-sm/4">
        {item.title}
        <span className="text-xs/4 font-normal tabular-nums whitespace-normal text-muted-foreground">
          {resetAt || workspace ? item.description : <UnknownReset />}
        </span>
      </span>
    ),
    description: null,
    actions: <ForkLimitSwitch key={item.id} {...offer} actions={item.actions} />,
  };
};

function UnknownReset() {
  const gt = useGT();
  return gt`Reset time unavailable`;
}
