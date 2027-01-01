import {
  FORK_CHECK_ICON,
  type ForkPaymentMark,
  forkPaymentIcon,
  forkPaymentWords,
} from "@t3tools/client-runtime/state/fork-payment-marks";
import { View } from "react-native";
import { Path, Svg } from "react-native-svg";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { CommaServiceIcon } from "../threads/CommaServiceIcon";

const SIZE = 18;
const NAME_HEIGHT = 13;
const TILE = 2;

/** How someone is paid, drawn as the company draws itself. One that spells its name is its name. */
function PaymentMark({ mark }: { readonly mark: ForkPaymentMark }) {
  const isDark = useAppearancePreferences().themeAppearance === "dark";
  const { isName, onDark, paths, viewBox } = mark;
  const isTiled = isDark && onDark === "tile";
  const height = isName ? NAME_HEIGHT : isTiled ? SIZE - 2 * TILE : SIZE;
  const drawn = (
    <Svg
      width={(height * viewBox[2]) / viewBox[3]}
      height={height}
      viewBox={viewBox.join(" ")}
      {...(isName ? { accessible: true, accessibilityLabel: mark.name } : {})}
    >
      {paths.map(({ d, fill }) => (
        <Path key={d} d={d} fill={isDark && onDark && !isTiled ? onDark : fill} />
      ))}
    </Svg>
  );
  return isTiled ? (
    <View className="rounded bg-white" style={{ padding: TILE }}>
      {drawn}
    </View>
  ) : (
    drawn
  );
}

const PLAIN = { link: "link", card: "creditcard", bank: "building.columns" } as const;

function CheckIcon() {
  const color = useControlTheme().colors["--color-icon-subtle"];
  return (
    <Svg width={SIZE} height={SIZE} viewBox="0 0 24 24" fill="none">
      {FORK_CHECK_ICON.map((d) => (
        <Path
          key={d}
          d={d}
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </Svg>
  );
}

/** A service in a bot's own words, with its mark where the app has the real one. */
export function InboxService({ service }: { readonly service: string }) {
  const icon = forkPaymentIcon(service);
  const mark = icon === null || typeof icon === "string" ? null : icon;
  const words = forkPaymentWords(mark, service);
  return (
    <View className="flex-row items-center gap-2">
      {mark ? (
        <PaymentMark mark={mark} />
      ) : icon === "check" ? (
        <CheckIcon />
      ) : typeof icon === "string" ? (
        <SymbolView name={PLAIN[icon]} size={SIZE} tintColorClassName="accent-icon-subtle" />
      ) : /^\s*slack\b/i.test(service) ? (
        <CommaServiceIcon platform="slack" size={SIZE} />
      ) : null}
      {words ? (
        <AppText textRole="body" className="shrink">
          {words}
        </AppText>
      ) : null}
    </View>
  );
}
