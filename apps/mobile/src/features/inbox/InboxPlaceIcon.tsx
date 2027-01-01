import type { ForkInboxPlace } from "@t3tools/client-runtime/state/fork-inbox-folders";
import IconBrandInstagram from "@tabler/icons-react-native/IconBrandInstagram";
import { withUniwind } from "uniwind";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { PullRequestGlyph } from "../pull-requests/pullRequestGlyphs";
import { CommaServiceIcon } from "../threads/CommaServiceIcon";

type App = "imessage" | "gmail" | "slack" | "instagram";
const SYMBOLS: Record<Exclude<ForkInboxPlace, App>, AppSymbolName> = {
  inbox: "tray",
  decisions: "arrow.triangle.turn.up.right.diamond",
  money: "banknote",
  access: "key",
  updates: "newspaper",
  drafts: "paperplane",
  mass: "person.2",
  reviews: "eye",
  "pull-requests": PullRequestGlyph.pullRequest,
  content: "paintpalette",
};
const Instagram = withUniwind(IconBrandInstagram);

export function InboxPlaceIcon({ place }: { readonly place: ForkInboxPlace }) {
  switch (place) {
    case "imessage":
    case "gmail":
    case "slack":
      return <CommaServiceIcon platform={place} size={18} />;
    case "instagram":
      return <Instagram size={20} colorClassName="accent-icon" />;
    default:
      return <SymbolView name={SYMBOLS[place]} size={19} tintColorClassName="accent-icon" />;
  }
}
