import { msg } from "gt-i18n";
import { Text } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { useTheme } from "../../ui/theme.ts";
import { AuthOrchestrationOperateScope, AuthProvidersManageScope } from "@t3tools/contracts/auth";
import { isManagedDriverAllowed } from "@t3tools/contracts/managedPolicy";
import type { ForkSignInTarget } from "@t3tools/client-runtime/state/thread-requests";
import { useAtomValue } from "@effect/atom-react";
import { environmentPresentations } from "../../state/environments.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { settingsTargetsAtom } from "../settings/EnvironmentPicker.tsx";
import { AccessFrame, AccessQuietButton } from "./ForkAccessFrame.tsx";
import type { AccessPlace } from "./ForkPreparedAction.tsx";
import { ProviderIcon } from "../modelPicker/ProviderIcon.tsx";
import { ProviderAccount } from "../settings/ProvidersScreen.tsx";
/** The sign-in of a provider's settings page, in the frame of an access card. */
export function ForkInboxSignIn({
  place,
  ...inbox
}: ForkSignInTarget & { readonly place: AccessPlace }) {
  const m = useMessages();
  const theme = useTheme();
  const { environmentId } = inbox.threadRef;
  const environment = useAtomValue(settingsTargetsAtom).find(
    (t) => t.environmentId === environmentId,
  );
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
      <Text fontSize={14} color={theme.secondary}>
        {permitted
          ? m(msg("Configure a provider with in-app sign-in in web or desktop Settings."))
          : m(msg("Limited permissions"))}
      </Text>
    );
  const name = provider.displayName ?? provider.driver;
  return (
    <AccessFrame
      icon={<ProviderIcon driver={provider.driver} size={28} />}
      name={name}
      line={provider.auth.email?.trim()}
      where={environment.label}
      start={place.start}
      end={
        place.onDecline ? (
          <AccessQuietButton
            label={m(msg({ context: "verb, refuses the secret request" })`Decline`)}
            disabled={place.disabled}
            onPress={place.onDecline}
          />
        ) : null
      }
    >
      <ProviderAccount
        key={inbox.instanceId}
        provider={provider}
        inbox={inbox}
        always
        environmentId={environmentId}
        environmentLabel={environment.label}
      />
    </AccessFrame>
  );
}
