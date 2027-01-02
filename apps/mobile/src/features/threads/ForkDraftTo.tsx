// fork: comma-drafts. Who a draft goes to and through which app, for its card and its Inbox page.
import { emailDraftLinkInfo } from "@t3tools/client-runtime/state/fork-bots";
import { draftRecipient, isPerson } from "@t3tools/client-runtime/state/fork-draft-people";
import { forkPhoneNumber } from "@t3tools/client-runtime/state/fork-inbox-text";
import { T, useGT } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Linking, Pressable, useWindowDimensions, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Face } from "./CommaDraftWindow";
import { CommaServiceIcon } from "./CommaServiceIcon";
import type { CommaDraftItem } from "./useOpenDraft";

/** One chip, and the line it stands on, which is as tall as the buttons beside it. */
function useLine() {
  const { fontScale } = useWindowDimensions();
  const chip = Math.max(32, 24 * fontScale + 8);
  return { chip, line: Math.max(44, chip) };
}

/** The app a draft goes out through, which opens the conversation there. */
export function DraftAppIcon({ item }: { readonly item: CommaDraftItem }) {
  const gt = useGT();
  const { line } = useLine();
  const link = emailDraftLinkInfo(item);
  const logo = <CommaServiceIcon platform={item.platform} size={18} />;
  return link ? (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={
        link.customLabel ?? (link.kind === "gmail" ? gt`Open in Gmail` : gt`Open in Comma`)
      }
      hitSlop={10}
      className="justify-center active:opacity-60"
      style={{ height: line }}
      onPress={() => void Linking.openURL(link.url)}
    >
      {logo}
    </Pressable>
  ) : (
    <View className="justify-center" style={{ height: line }}>
      {logo}
    </View>
  );
}

const Chip = ({ children }: { readonly children: ReactNode }) => {
  const { chip } = useLine();
  return (
    <View
      className="max-w-full flex-row items-center gap-1.5 rounded-lg bg-foreground/5 px-2 py-1"
      style={{ minHeight: chip }}
    >
      {children}
    </View>
  );
};

/** Everybody it goes to. A tap says their numbers, and who is in a group with a name. */
export function DraftTo({ item }: { readonly item: CommaDraftItem }) {
  const { chip, line } = useLine();
  const [showsMore, setShowsMore] = useState(false);
  const { recipientName: name, recipientAddress } = item;
  const people = item.recipients?.length ? item.recipients : [{ name, address: recipientAddress }];
  const isNamedGroup =
    draftRecipient(item).isGroup && name !== "" && name !== recipientAddress && !name.includes(",");
  return (
    <View className="min-w-0 flex-1 flex-row items-start gap-2">
      <DraftAppIcon item={item} />
      <View className="justify-center" style={{ height: line }}>
        <AppText className="text-foreground-muted">
          <T context="who a message goes to">To</T>
        </AppText>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showsMore }}
        className="min-w-0 flex-1 gap-1 active:opacity-70"
        style={{ paddingVertical: (line - chip) / 2 }}
        onPress={() => setShowsMore(!showsMore)}
      >
        <View className="flex-row flex-wrap gap-1.5">
          {isNamedGroup ? (
            <Chip>
              <SymbolView name="person.2" size={15} tintColorClassName="accent-foreground-muted" />
              <AppText className="shrink font-t3-medium text-foreground">{name}</AppText>
            </Chip>
          ) : (
            people.map((person) => (
              <Chip key={person.address}>
                {person.name && person.name !== person.address && isPerson(person.name) ? (
                  <Face name={person.name} />
                ) : null}
                <AppText className="shrink font-t3-medium text-foreground">
                  {person.name || person.address}
                </AppText>
              </Chip>
            ))
          )}
        </View>
        {showsMore ? (
          people.map((person) => (
            <AppText
              key={person.address}
              selectable
              textRole="footnote"
              className="text-foreground-muted"
            >
              {person.name && person.name !== person.address
                ? `${person.name}  ${forkPhoneNumber(person.address)}`
                : forkPhoneNumber(person.address)}
            </AppText>
          ))
        ) : isNamedGroup ? (
          <AppText textRole="footnote" numberOfLines={2} className="text-foreground-muted">
            {people.map((person) => person.name || person.address).join(", ")}
          </AppText>
        ) : null}
      </Pressable>
    </View>
  );
}
