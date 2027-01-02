import {
  type ForkInboxPlace,
  forkInboxPlaceColor,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import Svg, { Path } from "react-native-svg";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import { CommaServiceIcon } from "../threads/CommaServiceIcon";
import { InstagramIcon } from "./InstagramIcon";

type Drawn = "imessage" | "gmail" | "slack" | "instagram" | "decisions";
const SYMBOLS: Record<Exclude<ForkInboxPlace, Drawn>, AppSymbolName> = {
  inbox: "tray",
  payments: "creditcard",
  money: "banknote",
  access: "key",
  scheduling: "calendar",
  updates: "newspaper",
  drafts: "paperplane",
  mass: "person.2",
  reviews: "eye",
  "pull-requests": PullRequestGlyph.pullRequest,
  content: "paintpalette",
};
/** The web's own signpost, so both apps show one. */
const SIGNPOST = [
  "M12 13v8",
  "M12 3v3",
  "M18 6a2 2 0 0 1 1.387.56l2.307 2.22a1 1 0 0 1 0 1.44l-2.307 2.22A2 2 0 0 1 18 13H6a2 2 0 0 1-1.387-.56l-2.306-2.22a1 1 0 0 1 0-1.44l2.306-2.22A2 2 0 0 1 6 6z",
];

export function InboxPlaceIcon(props: {
  readonly place: ForkInboxPlace;
  readonly size?: number;
  /** In the color of its kind, as on its rows. A folder holds several kinds and has none. */
  readonly colored?: boolean;
}) {
  const { colors, colorScheme } = useControlTheme();
  const { place, size = 19 } = props;
  const shades = props.colored ? forkInboxPlaceColor(place) : undefined;
  const color = shades?.[colorScheme === "dark" ? 1 : 0] ?? colors["--color-icon"];
  switch (place) {
    case "imessage":
    case "gmail":
    case "slack":
      return <CommaServiceIcon platform={place} size={size - 1} />;
    case "instagram":
      return <InstagramIcon size={size - 1} />;
    case "decisions":
      return (
        <Svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {SIGNPOST.map((d) => (
            <Path key={d} d={d} />
          ))}
        </Svg>
      );
    default:
      return <SymbolView name={SYMBOLS[place]} size={size} weight="medium" tintColor={color} />;
  }
}
