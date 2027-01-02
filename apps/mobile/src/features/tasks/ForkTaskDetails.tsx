import { forkPhoneHref, forkPhoneNumber } from "@t3tools/client-runtime/state/fork-inbox-text";
import type { ForkTaskEntry } from "@t3tools/client-runtime/state/fork-tasks";
import { forkTaskDayLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { forkTaskPart } from "@t3tools/contracts/forkTasks";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { tryCopyTextWithHaptic } from "../../lib/copyTextWithHaptic";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { forkTaskCard } from "../../state/fork-tasks";
import { useWorkspaceRoot } from "../inbox/useInboxQuestion";
import { QuestionMarkdown } from "../threads/ForkQuestionCard";
import { QUESTION_CARD } from "../threads/forkQuestionPlaces";
import { forkTaskMapUrl } from "./forkTaskMapUrl";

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

export function CopyButton({ label, value }: { readonly label: string; readonly value: string }) {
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

export function Row(props: {
  readonly label: string;
  /** It is not as it was before. */
  readonly careful?: boolean;
  readonly action?: ReactNode;
  readonly children: ReactNode;
}) {
  // Text this large leaves no room for two columns.
  const stacked = useWindowDimensions().fontScale >= 1.5;
  return (
    <View
      className={cn(
        "min-h-11 flex-row items-center border-t ps-4",
        props.careful ? "border-warning-border bg-warning" : "border-border",
        !props.action && "pe-4",
      )}
    >
      {/* A gap of half a point measures text narrower than it is drawn, which then ends in an empty line. */}
      <View
        className={cn("min-w-0 flex-1 py-2.5", !stacked && "flex-row")}
        style={{ columnGap: 10 }}
      >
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

export const Value = (props: { readonly children: string }) => (
  <AppText selectable textRole="body">
    {props.children}
  </AppText>
);

/** Who to talk to and what to have at hand. Each row draws the line above it. */
function Needs({ task, nowMs }: About) {
  const gt = useGT();
  const locale = useLocale();
  const { contact, person, place, hours, facts = [], links = [], bring = [], notBefore } = task;
  const open = (url: string) => void tryOpenExternalUrl(url);
  const phone = contact?.phone;
  const email = contact?.email;
  const address = place?.address;
  const other = person !== contact?.name ? person : undefined;
  const isBare = !contact && !other && !hours && !place && !notBefore;
  if (isBare && facts.length + links.length + bring.length === 0) return null;
  return (
    <View className={cn(QUESTION_CARD, "mb-4")}>
      {contact ? (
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
              icon="phone"
              label={gt({ context: "verb, phone" })`Call`}
              accessibilityLabel={gt`Call ${{ name: contact.name }}`}
              onPress={() => open(forkPhoneHref(phone))}
            />
          ) : email ? (
            <Button
              icon="envelope"
              label={gt({ context: "verb, write an email" })`Email`}
              accessibilityLabel={gt`Write to ${{ name: contact.name }}`}
              onPress={() => open(`mailto:${email}`)}
            />
          ) : null}
        </View>
      ) : null}
      {/* The first line goes under the card's own edge. */}
      <View style={{ marginTop: contact ? 0 : -1 }}>
        {phone ? (
          <Row label={gt`Phone`} action={<CopyButton label={gt`Phone`} value={phone} />}>
            <Value>{forkPhoneNumber(phone)}</Value>
          </Row>
        ) : null}
        {contact && email ? (
          <Row
            label={gt`Email`}
            action={
              <>
                {phone ? (
                  <RowButton
                    icon="envelope"
                    label={gt`Write to ${{ name: contact.name }}`}
                    onPress={() => open(`mailto:${email}`)}
                  />
                ) : null}
                <CopyButton label={gt`Email`} value={email} />
              </>
            }
          >
            <Value>{email}</Value>
          </Row>
        ) : null}
        {other ? (
          <Row label={gt`With`}>
            <Value>{other}</Value>
          </Row>
        ) : null}
        {place ? (
          <Row
            label={gt`Where`}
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
        {hours ? (
          <Row label={gt({ context: "opening hours" })`Hours`}>
            <Value>{hours}</Value>
          </Row>
        ) : null}
        {notBefore ? (
          <Row label={gt`Not before`}>
            <Value>{forkTaskDayLabel(notBefore, nowMs, locale)}</Value>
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
        {bring.length > 0 ? (
          <Row label={gt({ context: "things to take along" })`Bring`}>
            {bring.map((thing) => (
              <Value key={thing}>{thing}</Value>
            ))}
          </Row>
        ) : null}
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
      </View>
    </View>
  );
}

/** What to say, with room between the lines, since it is read while someone is on the phone. */
function Script({ script }: { readonly script: string }) {
  const gt = useGT();
  const { fontScale } = useWindowDimensions();
  return (
    <View className={cn(QUESTION_CARD, "mb-4")}>
      <View className="min-h-11 flex-row items-center ps-4">
        <AppText
          accessibilityRole="header"
          textRole="footnote"
          className="min-w-0 flex-1 font-t3-medium"
        >
          {gt`What to say`}
        </AppText>
        <CopyButton label={gt`What to say`} value={script} />
      </View>
      <AppText
        selectable
        textRole="body"
        className="px-4 pb-4"
        style={{ lineHeight: 27 * fontScale }}
      >
        {script}
      </AppText>
    </View>
  );
}

/** What the bot did and why it stopped, which nobody needs to do the task. */
function Background({ task, bot }: { readonly task: ForkTaskEntry; readonly bot: string }) {
  const gt = useGT();
  const [isOpen, setOpen] = useState(false);
  const { fontScale } = useWindowDimensions();
  return (
    <View className="px-1 pb-2">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        className="min-h-11 flex-row items-center gap-1.5 self-start active:opacity-60"
        onPress={() => setOpen(!isOpen)}
      >
        <SymbolView
          name={isOpen ? "chevron.down" : "chevron.right"}
          size={12}
          weight="semibold"
          tintColorClassName="accent-foreground-muted"
        />
        <AppText textRole="footnote" className="shrink text-foreground-muted">
          {gt`What ${{ bot }} did`}
        </AppText>
        <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
          {String(task.did.length)}
        </AppText>
      </Pressable>
      {isOpen ? (
        <View className="gap-1.5 pb-2">
          {task.did.map((step) => (
            <View key={step} className="flex-row gap-2.5">
              <View className="justify-center" style={{ height: 19 * fontScale }}>
                <SymbolView
                  name="checkmark"
                  size={12}
                  weight="medium"
                  tintColorClassName="accent-adaptive-emerald-600-400"
                />
              </View>
              <AppText selectable textRole="footnote" className="min-w-0 flex-1">
                {step}
              </AppText>
            </View>
          ))}
          <AppText selectable textRole="footnote" className="text-foreground-muted">
            {task.stopped}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

interface About {
  readonly task: ForkTaskEntry;
  readonly nowMs: number;
}

/** What to do first, then what it takes, then what its bot already did. */
export function ForkTaskDetails({
  bot,
  payment,
  ...about
}: About & {
  readonly bot: string;
  /** The card of a payment, with its button. */
  readonly payment: ReactNode;
}) {
  const { task } = about;
  const part = forkTaskPart(task);
  const gt = useGT();
  const { workspaceRoot } = useWorkspaceRoot(task);
  const { group } = forkTaskCard(task, useMessages()).asked;
  // Needed while they talk, before there is an outcome to pick. The likely one comes first.
  const likely = group.first.card.options[0]!.label;
  const find = task.kind === "conversation" ? group.followsOf(likely) : [];
  return (
    <>
      {part || !task.payment ? (
        <View className="gap-2 px-1 pb-4">
          {part ? (
            <QuestionMarkdown
              value={part}
              environmentId={task.environmentId}
              threadId={task.threadId}
              workspaceRoot={workspaceRoot}
            />
          ) : null}
          {task.payment ? null : (
            <AppText selectable textRole="footnote" className="text-foreground-muted">
              {gt`Done when: ${{ state: task.doneWhen }}`}
            </AppText>
          )}
        </View>
      ) : null}
      {payment}
      {/* The card has the links of a payment, by their real address. */}
      <Needs {...about} task={task.payment ? { ...task, links: [] } : task} />
      {task.script ? <Script script={task.script} /> : null}
      {find.length > 0 ? (
        <View className="gap-1 px-1 pb-4">
          <AppText accessibilityRole="header" textRole="footnote" className="font-t3-medium">
            {gt`Find out`}
          </AppText>
          {find.map(({ key, card }) => (
            <View key={key} className="flex-row gap-2.5">
              <AppText textRole="body" className="text-foreground-muted">
                •
              </AppText>
              <AppText selectable textRole="body" className="min-w-0 flex-1">
                {card.question}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      <Background task={task} bot={bot} />
    </>
  );
}
