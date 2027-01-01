import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxFolderId,
  forkInboxFolderOf,
  forkInboxFolders,
  type ForkInboxPlace,
  forkInboxPlaceLabels,
} from "@t3tools/client-runtime/state/fork-inbox-folders";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Sheet } from "../../components/ui/Sheet";
import { SheetScrollView } from "../../components/ui/SheetScrollView";
import { cn } from "../../lib/cn";
import { appAtomRegistry } from "../../state/atom-registry";
import type { ForkInbox } from "../../state/fork-inbox-list";
import { inboxPlaceAtom, inboxPlaceSheetAtom, inboxView } from "../../state/fork-inbox-view";
import { InboxPlaceIcon } from "./InboxPlaceIcon";

const close = () => appAtomRegistry.set(inboxPlaceSheetAtom, false);

/** The folders of the Inbox with their parts, as the sidebar has them on a computer. */
export function InboxPlaceSheet(props: { readonly inbox: ForkInbox }) {
  return useAtomValue(inboxPlaceSheetAtom) ? <Places {...props} /> : null;
}

function Places({ inbox }: { readonly inbox: ForkInbox }) {
  const gt = useGT();
  const labels = forkInboxPlaceLabels(useMessages());
  const current = useAtomValue(inboxPlaceAtom);
  const [unfolded, setUnfolded] = useState<ReadonlySet<ForkInboxFolderId>>(
    new Set([forkInboxFolderOf(current)]),
  );
  const turn = (id: ForkInboxFolderId) =>
    setUnfolded((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <Sheet title={gt`Inbox`} onClose={close}>
      <SheetScrollView>
        {forkInboxFolders(inbox, current).map(({ id, today, parts }) => {
          const open = unfolded.has(id);
          return (
            <View key={id}>
              <View className={cn("flex-row items-center", current === id && "bg-primary/10")}>
                <PlaceRow place={id} label={labels[id]} today={today} current={current === id} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    open ? gt`Collapse ${{ name: labels[id] }}` : gt`Expand ${{ name: labels[id] }}`
                  }
                  accessibilityState={{ expanded: open }}
                  className="min-h-12 w-14 items-center justify-center active:opacity-60"
                  onPress={() => turn(id)}
                >
                  <SymbolView
                    name={open ? "chevron.down" : "chevron.right"}
                    size={13}
                    weight="semibold"
                    tintColorClassName="accent-foreground-muted"
                  />
                </Pressable>
              </View>
              {open
                ? parts.map((part, index) => (
                    <View
                      key={part.id}
                      className={cn(
                        "flex-row items-center pr-14",
                        current === part.id && "bg-primary/10",
                      )}
                    >
                      <PlaceRow
                        place={part.id}
                        label={labels[part.id]}
                        today={part.today}
                        current={current === part.id}
                        branch={index === parts.length - 1 ? "last" : "middle"}
                      />
                    </View>
                  ))
                : null}
            </View>
          );
        })}
      </SheetScrollView>
    </Sheet>
  );
}

function PlaceRow(props: {
  readonly place: ForkInboxPlace;
  readonly label: string;
  readonly today: number;
  readonly current: boolean;
  /** It is in the folder above, tied to it by a line. */
  readonly branch?: "middle" | "last";
}) {
  const gt = useGT();
  const { branch, today } = props;
  const due = today > 0 ? gt`${{ count: today }} today` : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={due ? `${props.label}, ${due}` : props.label}
      accessibilityState={{ selected: props.current }}
      className={cn(
        "min-h-12 min-w-0 flex-1 flex-row items-center gap-3 py-2 active:bg-subtle",
        branch ? "pl-14" : "pl-5",
      )}
      onPress={() => {
        inboxView.place(props.place);
        close();
      }}
    >
      {branch ? (
        <>
          {branch === "middle" ? (
            <View
              pointerEvents="none"
              className="absolute inset-y-0 left-[29px] border-l border-foreground/20"
            />
          ) : null}
          <View
            pointerEvents="none"
            className="absolute left-[29px] top-0 h-1/2 w-4 rounded-bl-lg border-b border-l border-foreground/20"
          />
        </>
      ) : null}
      <View className="w-5 items-center">
        <InboxPlaceIcon place={props.place} />
      </View>
      <AppText textRole="body" numberOfLines={1} className="min-w-0 flex-1">
        {props.label}
      </AppText>
      {due ? (
        <AppText textRole="footnote" className="tabular-nums text-danger-foreground">
          {due}
        </AppText>
      ) : null}
    </Pressable>
  );
}
