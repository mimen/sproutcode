import { isProviderSignInActive } from "@t3tools/client-runtime/provider-sign-in";
import { T, useGT, useMessages } from "gt-react";
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { isManagedDriverAllowed } from "@t3tools/contracts/managedPolicy";
import type { ForkSignInTarget } from "@t3tools/client-runtime/state/thread-requests";
import { type ComponentProps, type ContextType, createContext, type ReactNode, use } from "react";
import { cn } from "../../lib/utils";
import { useEnvironment, useEnvironmentProviders } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { ProviderAuthenticationSection } from "../settings/ProviderAuthenticationSection";
import type { SettingsRow } from "../settings/settingsLayout";
import { Button } from "../ui/button";
import { ACCESS_LINE, AccessFrame, AccessOnComposer } from "./ForkAccessSurface";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";

/** What the place that shows a sign-in or a command adds to its card. */
export interface AccessPlace {
  readonly start?: ReactNode;
  readonly page?: boolean;
  readonly disabled?: boolean;
  readonly onDecline?: (() => void) | undefined;
}

const SignInCard = createContext<
  | (AccessPlace & {
      readonly icon: ReactNode;
      readonly name: string;
      readonly where: string;
      readonly account: string | undefined;
      readonly target: Parameters<typeof serverEnvironment.providerAuthState>[0];
    })
  | undefined
>(undefined);

export function ForkInboxSignIn({ place, ...inbox }: ForkSignInTarget & { place?: AccessPlace }) {
  const gt = useGT();
  const { environmentId } = inbox.threadRef;
  const environment = useEnvironment(environmentId);
  const provider = useEnvironmentProviders()
    .get(environmentId)
    ?.find((p) => p.instanceId === inbox.instanceId);
  const manage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const operate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const permitted = manage && operate;
  const isOnComposer = use(AccessOnComposer);
  if (
    !permitted ||
    !environment?.serverConfig ||
    !provider?.enabled ||
    !provider.installed ||
    !provider.setup?.canAuthenticate ||
    !isManagedDriverAllowed(environment.serverConfig.managedPolicy, provider.driver)
  )
    return (
      <p
        role="status"
        className={cn("text-sm text-muted-foreground", isOnComposer ? "px-4 pb-3" : "py-2")}
      >
        {permitted ? gt`Provider settings are unavailable` : gt`Limited permissions`}
      </p>
    );
  const name = provider.displayName ?? provider.driver;
  return (
    <SignInCard
      value={{
        ...place,
        name,
        where: environment.label,
        account: provider.auth.email?.trim(),
        target: { environmentId, input: { instanceId: provider.instanceId } },
        icon: (
          <ProviderInstanceIcon
            driverKind={provider.driver}
            displayName={name}
            className="size-8"
            iconClassName="size-8"
          />
        ),
      }}
    >
      <ProviderAuthenticationSection
        key={inbox.instanceId}
        environmentId={environmentId}
        environmentLabel={environment.label}
        instanceId={provider.instanceId}
        provider={provider}
        readOnly={false}
        inbox={inbox}
      />
    </SignInCard>
  );
}

/** Settings' account row, drawn as an access card. The sign-in itself is the same one. */
export function ForkSignInRow(props: ComponentProps<typeof SettingsRow>) {
  const card = use(SignInCard);
  return card ? <SignInFrame {...props} card={card} /> : null;
}

function SignInFrame({
  card,
  ...props
}: ComponentProps<typeof SettingsRow> & {
  readonly card: NonNullable<ContextType<typeof SignInCard>>;
}) {
  const auth = useEnvironmentQuery(serverEnvironment.providerAuthState(card.target), useMessages());
  return (
    <AccessFrame
      icon={card.icon}
      name={card.name}
      // What the sign-in is doing, else whose account it is for.
      line={isProviderSignInActive(auth.data) ? props.description : card.account}
      where={card.where}
      start={card.start}
      page={card.page}
      end={
        <>
          {card.onDecline ? (
            <Button
              size="sm-touch"
              variant="ghost-muted"
              disabled={card.disabled}
              onClick={card.onDecline}
            >
              <T>Decline</T>
            </Button>
          ) : null}
          {props.control}
        </>
      }
    >
      {props.children ? <div className={cn(ACCESS_LINE, "px-4 py-2")}>{props.children}</div> : null}
      {props.status ? (
        <div className={cn(ACCESS_LINE, "px-4 py-3 text-sm font-medium")}>{props.status}</div>
      ) : null}
    </AccessFrame>
  );
}
