import { forkPhoneHref, forkPhoneNumber } from "@t3tools/client-runtime/state/fork-inbox-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import { forkTaskDayLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { useGT, useLocale } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { tryCopyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { QUESTION_CARD } from "../threads/forkQuestionPlaces";
import { forkTaskMapUrl } from "./forkTaskMapUrl";
import { useForkTaskDue } from "./ForkTaskRow";

/** A heading over one part of a task. */
export function ForkTaskPart(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <View className="gap-1 px-1 pb-4">
      <AppText
        accessibilityRole="header"
        textRole="footnote"
        className="font-t3-medium text-foreground-muted"
      >
        {props.label}
      </AppText>
      {props.children}
    </View>
  );
}

function RowButton(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      className="size-11 items-center justify-center active:opacity-60"
      onPress={props.onPress}
    >
      <SymbolView name={props.icon} size={17} tintColorClassName="accent-icon-muted" />
    </Pressable>
  );
}

function CopyButton({ label, value }: { readonly label: string; readonly value: string }) {
  const gt = useGT();
  const [copied, setCopied] = useState(false);
  return (
    <RowButton
      icon={copied ? "checkmark" : "doc.on.doc"}
      label={copied ? gt`Copied` : gt`Copy ${{ name: label }}`}
      onPress={() => void tryCopyTextWithHaptic(value).then(setCopied)}
    />
  );
}

function Row(props: {
  readonly label: string;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  // Text this large leaves no room for two columns.
  const stacked = useWindowDimensions().fontScale >= 1.5;
  return (
    <View
      className={cn(
        "min-h-11 flex-row items-center border-t border-border ps-4",
        !props.action && "pe-4",
      )}
    >
      <View className={cn("min-w-0 flex-1 py-2.5", !stacked && "flex-row gap-3")}>
        <AppText
          textRole="footnote"
          className={cn("text-foreground-muted", !stacked && "w-24")}
          style={{ lineHeight: stacked ? undefined : 23 }}
        >
          {props.label}
        </AppText>
        <View className={cn("min-w-0", !stacked && "flex-1")}>{props.children}</View>
      </View>
      {props.action}
    </View>
  );
}

const Value = (props: { readonly children: string }) => (
  <AppText selectable textRole="body">
    {props.children}
  </AppText>
);

/** Each row draws the line above it, so the first one goes under the card's own edge. */
function Card(props: { readonly head?: ReactNode; readonly children: ReactNode }) {
  return (
    <View className={cn(QUESTION_CARD, "mb-4")}>
      {props.head}
      <View style={{ marginTop: props.head ? 0 : -1 }}>{props.children}</View>
    </View>
  );
}

/** Everything needed to do the task: who, when, where, what to say and what to have at hand. */
export function ForkTaskDetails({
  task,
  nowMs,
}: {
  readonly task: ForkTaskEntry;
  readonly nowMs: number;
}) {
  const gt = useGT();
  const locale = useLocale();
  const dueOf = useForkTaskDue(nowMs);
  const { contact, person, place, hours, facts = [], links = [], bring, deadline } = task;
  const open = (url: string) => void tryOpenExternalUrl(url);
  const phone = contact?.phone;
  const email = contact?.email;
  const address = place?.address;
  const due = deadline && dueOf(deadline.date);
  const hasLast = links.length > 0 || bring?.length || task.notBefore || deadline;
  return (
    <>
      {contact || person || hours || place || facts.length > 0 ? (
        <Card
          head={
            contact ? (
              <View className="flex-row flex-wrap items-center gap-3 px-4 py-3.5">
                <View className="min-w-32 flex-1">
                  <AppText selectable textRole="body" className="font-t3-medium">
                    {contact.name}
                  </AppText>
                  {contact.company ? (
                    <AppText selectable textRole="footnote" className="text-foreground-muted">
                      {contact.company}
                    </AppText>
                  ) : null}
                </View>
                {phone ? (
                  <Button
                    tone="primary"
                    icon="phone"
                    label={gt({ context: "verb, phone" })`Call`}
                    accessibilityLabel={gt`Call ${{ name: contact.name }}`}
                    onPress={() => open(forkPhoneHref(phone))}
                  />
                ) : null}
              </View>
            ) : null
          }
        >
          {phone ? (
            <Row label={gt`Phone`} action={<CopyButton label={gt`Phone`} value={phone} />}>
              <Value>{forkPhoneNumber(phone)}</Value>
            </Row>
          ) : null}
          {contact && email ? (
            <Row
              label={gt`Email`}
              action={
                <RowButton
                  icon="envelope"
                  label={gt`Write to ${{ name: contact.name }}`}
                  onPress={() => open(`mailto:${email}`)}
                />
              }
            >
              <Value>{email}</Value>
            </Row>
          ) : null}
          {person && person !== contact?.name ? (
            <Row label={gt({ context: "a person" })`Who`}>
              <Value>{person}</Value>
            </Row>
          ) : null}
          {hours ? (
            <Row label={gt({ context: "opening hours" })`Hours`}>
              <Value>{hours}</Value>
            </Row>
          ) : null}
          {place ? (
            <Row
              label={gt`Place`}
              action={
                <RowButton
                  icon="arrow.triangle.turn.up.right.diamond"
                  label={gt`Directions to ${{ place: place.name }}`}
                  onPress={() => open(forkTaskMapUrl(address ?? place.name))}
                />
              }
            >
              <Value>{place.name}</Value>
              {address ? (
                <AppText selectable textRole="footnote" className="text-foreground-muted">
                  {address}
                </AppText>
              ) : null}
            </Row>
          ) : null}
          {facts.map(({ label, value }) => (
            <Row
              key={`${label}\n${value}`}
              label={label}
              action={<CopyButton label={label} value={value} />}
            >
              <Value>{value}</Value>
            </Row>
          ))}
        </Card>
      ) : null}
      {task.script ? (
        <ForkTaskPart label={gt`What to say`}>
          <Value>{task.script}</Value>
        </ForkTaskPart>
      ) : null}
      {hasLast ? (
        <Card>
          {links.map(({ label, url }) => (
            <Pressable
              key={`${label}\n${url}`}
              accessibilityRole="link"
              accessibilityLabel={label}
              className="min-h-11 flex-row items-center gap-3 border-t border-border px-4 py-2.5 active:bg-subtle"
              onPress={() => open(url)}
            >
              <AppText textRole="body" className="min-w-0 flex-1 text-primary-text">
                {label}
              </AppText>
              <SymbolView name="arrow.up.right" size={14} tintColorClassName="accent-icon-muted" />
            </Pressable>
          ))}
          {bring?.length ? (
            <Row label={gt({ context: "things to take along" })`Bring`}>
              {bring.map((thing) => (
                <Value key={thing}>{thing}</Value>
              ))}
            </Row>
          ) : null}
          {task.notBefore ? (
            <Row label={gt`Not before`}>
              <Value>{forkTaskDayLabel(task.notBefore, nowMs, locale)}</Value>
            </Row>
          ) : null}
          {deadline && due ? (
            <Row label={gt`Deadline`}>
              <AppText
                selectable
                textRole="body"
                className={cn("tabular-nums", due.over && "text-danger-foreground")}
              >
                {due.label}
              </AppText>
              <AppText selectable textRole="footnote" className="text-foreground-muted">
                {deadline.lost}
              </AppText>
            </Row>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}
