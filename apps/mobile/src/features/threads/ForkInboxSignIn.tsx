import { T, useGT } from "gt-react-native";
import { View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { isManagedDriverAllowed } from "@t3tools/contracts/managedPolicy";
import type { ForkSignInTarget } from "@t3tools/client-runtime/state/thread-requests";
import { useAtomValue } from "@effect/atom-react";
import { environmentPresentations } from "../../state/presentation";
import { useEnvironmentScope } from "../../state/session";
import { useEnvironments } from "../../state/environments";
import { ProviderIcon } from "../../components/ProviderIcon";
import { ACCESS_LINE, AccessFrame, AccessQuietButton } from "./ForkAccessFrame";
import type { AccessPlace } from "./ForkPreparedAction";
import { ProviderAccount } from "../settings/ProviderAccount";
/** The sign-in of a provider's settings page, in the frame of an access card. */
export function ForkInboxSignIn({
  place,
  ...inbox
}: ForkSignInTarget & { readonly place: AccessPlace }) {
  const gt = useGT();
  const { environmentId } = inbox.threadRef;
  const environment = useEnvironments().environments.find((t) => t.environmentId === environmentId);
  const provider = useAtomValue(environmentPresentations.providersByEnvironmentAtom)
    .get(environmentId)
    ?.find((p) => p.instanceId === inbox.instanceId);
  const manage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const operate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const permitted = manage && operate;
  if (
    !permitted ||
    !environment?.serverConfig ||
    !provider?.enabled ||
    !provider.installed ||
    !provider.setup?.canAuthenticate ||
    !isManagedDriverAllowed(environment.serverConfig.managedPolicy, provider.driver)
  )
    return (
      <AppText textRole="footnote" className="text-foreground-secondary">
        {permitted ? (
          <T>Configure a provider with in-app sign-in in web or desktop Settings.</T>
        ) : (
          <T>Limited permissions</T>
        )}
      </AppText>
    );
  const name = provider.displayName ?? provider.driver;
  return (
    <AccessFrame
      icon={<ProviderIcon provider={provider.driver} size={28} />}
      name={name}
      line={provider.auth.email?.trim()}
      where={environment.label}
      start={place.start}
      end={
        place.onDecline ? (
          <AccessQuietButton
            label={gt({ context: "verb, refuses the secret request" })`Decline`}
            disabled={place.disabled}
            onPress={place.onDecline}
          />
        ) : null
      }
    >
      <View className={ACCESS_LINE}>
        <ProviderAccount
          key={inbox.instanceId}
          provider={provider}
          inbox={inbox}
          always
          environment={environment}
        />
      </View>
    </AccessFrame>
  );
}
