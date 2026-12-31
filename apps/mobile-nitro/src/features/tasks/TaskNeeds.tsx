import {
  forkInboxFactAction,
  forkPhoneHref,
  forkPhoneNumber,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkTaskDayLabel } from "@t3tools/client-runtime/state/fork-task-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import { msg } from "gt-i18n";
import { Platform } from "nitro-ui-core";
import { Text, View } from "nitro-ui-renderer";
import { Fragment, type ReactNode } from "react";

import { useFormattingLocale, useMessages } from "../../i18n/messages.ts";
import { copyText, openUrl } from "../../platform/native.ts";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { InboxCard } from "../inbox/InboxCard.tsx";
import { TaskDeadline } from "./TaskFacts.tsx";

const mapsHref = (address: string) =>
  Platform.OS === "ios"
    ? `https://maps.apple.com/?q=${encodeURIComponent(address)}`
    : forkInboxFactAction("address", address)!.href;

function Value({ children }: { readonly children: string }) {
  const theme = useTheme();
  return (
    <Text fontSize={16} lineHeight={22} color={theme.foreground} numberOfLines={0}>
      {children}
    </Text>
  );
}

/** A value that opens something, with the icon that says so at its end. */
function Opens(props: { readonly text: string; readonly href: string }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => openUrl(props.href)}
      // Taller to the touch than the line it takes.
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 36,
        marginTop: -7,
        marginBottom: -7,
      }}
    >
      <Text
        fontSize={16}
        lineHeight={22}
        color={theme.primaryText}
        numberOfLines={0}
        layout={{ flex: 1 }}
      >
        {props.text}
      </Text>
      <Icon name="arrow.up.right" size={13} color={theme.primaryText} />
    </Pressable>
  );
}

/** Everything the user needs at hand to do it, in one card. Null when the task has none of it. */
export function TaskNeeds({
  task,
  nowMs,
}: {
  readonly task: ForkTaskEntry;
  readonly nowMs: number;
}) {
  const m = useMessages();
  const theme = useTheme();
  const locale = useFormattingLocale();
  const { contact, place, deadline } = task;
  const rows: { readonly id: string; readonly label: string; readonly value: ReactNode }[] = [];
  const row = (id: string, label: string, value: ReactNode) => rows.push({ id, label, value });
  if (contact?.phone)
    row("phone", m(msg("Phone")), <Value>{forkPhoneNumber(contact.phone)}</Value>);
  if (contact?.email)
    row("email", m(msg("Email")), <Opens text={contact.email} href={`mailto:${contact.email}`} />);
  if (task.person && task.person !== contact?.name)
    row(
      "person",
      m(msg({ context: "who else has to be there" })`With`),
      <Value>{task.person}</Value>,
    );
  if (task.hours) row("hours", m(msg("Hours")), <Value>{task.hours}</Value>);
  if (place)
    row(
      "place",
      m(msg({ context: "where a task is done" })`Place`),
      <>
        <Value>{place.name}</Value>
        {place.address ? <Opens text={place.address} href={mapsHref(place.address)} /> : null}
      </>,
    );
  task.facts?.forEach(({ label, value }, index) =>
    row(
      `fact:${index}`,
      label,
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View layout={{ flex: 1 }}>
          <Value>{value}</Value>
        </View>
        <Pressable
          onPress={() => copyText(value)}
          accessibilityTitle={m(msg`Copy ${{ label }}`)}
          layout={{
            width: 44,
            height: 44,
            marginTop: -11,
            marginBottom: -11,
            marginRight: -12,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="doc.on.doc" size={16} color={theme.iconMuted} />
        </Pressable>
      </View>,
    ),
  );
  if (task.script)
    row(
      "script",
      m(msg({ context: "what to say on a call" })`Script`),
      <Value>{task.script}</Value>,
    );
  if (task.links?.length)
    row(
      "links",
      m(msg("Links")),
      task.links.map(({ label, url }, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- two links can be the same
        <Opens key={index} text={label} href={url} />
      )),
    );
  if (task.bring?.length)
    row(
      "bring",
      m(msg({ context: "things to take along" })`Bring`),
      task.bring.map((thing, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- two lines can be the same
        <Value key={index}>{thing}</Value>
      )),
    );
  if (task.notBefore)
    row(
      "not-before",
      m(msg({ context: "the first day a task can be done" })`Earliest`),
      <Value>{forkTaskDayLabel(task.notBefore, nowMs, locale)}</Value>,
    );
  if (deadline)
    row(
      "deadline",
      m(msg("Deadline")),
      <>
        <TaskDeadline day={deadline.date} nowMs={nowMs} />
        <Value>{deadline.lost}</Value>
      </>,
    );
  if (!contact && rows.length === 0) return null;
  const { phone } = contact ?? {};
  return (
    <InboxCard>
      {contact ? (
        <View
          layout={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 12,
            padding: 14,
          }}
        >
          <View layout={{ flex: 1, minWidth: 140 }}>
            <Text
              fontSize={16}
              lineHeight={22}
              fontWeight="medium"
              color={theme.foreground}
              numberOfLines={0}
            >
              {contact.name}
            </Text>
            {contact.company ? (
              <Text fontSize={14} lineHeight={20} color={theme.muted} numberOfLines={0}>
                {contact.company}
              </Text>
            ) : null}
          </View>
          {phone ? (
            <Button
              tone="primary"
              icon="phone"
              label={m(msg({ context: "verb, phone" })`Call`)}
              onPress={() => openUrl(forkPhoneHref(phone))}
            />
          ) : null}
        </View>
      ) : null}
      {rows.map(({ id, label, value }, index) => (
        <Fragment key={id}>
          {contact || index > 0 ? (
            <View layout={{ height: 1 }} style={{ background: theme.border }} />
          ) : null}
          <View
            layout={{ flexDirection: "row", gap: 12, paddingHorizontal: 14, paddingVertical: 11 }}
          >
            <Text
              fontSize={14}
              lineHeight={22}
              color={theme.muted}
              numberOfLines={0}
              layout={{ width: 92 }}
            >
              {label}
            </Text>
            <View layout={{ flex: 1, minWidth: 0, gap: 4 }}>{value}</View>
          </View>
        </Fragment>
      ))}
    </InboxCard>
  );
}
