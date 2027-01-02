import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation } from "@react-navigation/native";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import {
  FORK_FACT_MARKS,
  FORK_GITHUB_COLORS,
  FORK_OCTICONS,
  type ForkOcticon,
} from "@t3tools/client-runtime/state/fork-github-art";
import {
  type ForkPullRequestBadge,
  type ForkPullRequestFact,
  forkFollowersLine,
  forkPullRequestCard,
  forkPullRequestProgress,
  forkPullRequestSummary,
} from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { resolveSubagentMetadata } from "@t3tools/client-runtime/state/subagent-display";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { forkInboxPullRequestUrl } from "@t3tools/contracts/forkInboxPullRequest";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import { useGT, useMessages } from "gt-react-native";
import { type ReactNode, useId, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";

import { ProviderIcon } from "../../components/ProviderIcon";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { useNowMinuteMs } from "../../lib/clock";
import { tryOpenWebLink } from "../../lib/openExternalUrl";
import { appAtomRegistry } from "../../state/atom-registry";
import { useEnvironmentServerConfig, useQuietThreadShell } from "../../state/entities";
import { PullRequestMarkdownRepository } from "../pull-requests/PullRequestMarkdown";
import { PullRequestAvatar } from "../pull-requests/PullRequestPresentation";
import type { PullRequestParams } from "../pull-requests/usePullRequestDiff";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { ForkPullRequestDescription } from "./ForkPullRequestDescription";
import { useInboxPullRequest, useSettleInboxPullRequest } from "./useInboxPullRequest";

const useColors = () => FORK_GITHUB_COLORS[useAppearancePreferences().themeAppearance];

const TONES = { good: "good", bad: "bad", wait: "wait", warn: "wait", none: "muted" } as const;
/** What is unfolded. A row that scrolls out of a long list loses its own state. */
const openPartsAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(Atom.keepAlive);
function useOpenPart(key: string) {
  const open = useAtomValue(openPartsAtom, (parts) => parts.has(key));
  const toggle = () =>
    appAtomRegistry.update(openPartsAtom, (parts) => {
      const next = new Set(parts);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return [open, toggle] as const;
}

function Octicon(props: {
  readonly name: ForkOcticon;
  readonly color: string;
  readonly size?: number;
  readonly turn?: number;
}) {
  const size = props.size ?? 16;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      style={props.turn ? { transform: [{ rotate: `${props.turn}deg` }] } : undefined}
    >
      <Path d={FORK_OCTICONS[props.name]} fill={props.color} />
    </Svg>
  );
}

function StateBadge({ state, icon, label }: ForkPullRequestBadge) {
  const colors = useColors();
  const shipping = icon === "running";
  return (
    <View
      className={cn(
        "min-h-6 shrink-0 flex-row items-center gap-1 rounded-full px-2.5",
        shipping && "border",
      )}
      style={{ backgroundColor: shipping ? colors.inset : colors[state], borderColor: colors.line }}
    >
      <Octicon name={icon ?? state} color={shipping ? colors.wait : "#ffffff"} size={14} />
      <AppText
        numberOfLines={1}
        textRole="label"
        className="font-t3-medium"
        style={{ color: shipping ? colors.fg : "#ffffff" }}
      >
        {label}
      </AppText>
    </View>
  );
}

function Branch(props: { readonly name: string; readonly className: string }) {
  const colors = useColors();
  return (
    <View
      className={cn("rounded-md px-1.5 py-0.5", props.className)}
      style={{ backgroundColor: colors.tag }}
    >
      <AppText numberOfLines={1} className="font-mono text-2xs" style={{ color: colors.link }}>
        {props.name}
      </AppText>
    </View>
  );
}

/** The agent that asks, by its model. */
function Agent({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const m = useMessages();
  const colors = useColors();
  const selection = useQuietThreadShell(threadRef)?.modelSelection;
  const provider = useEnvironmentServerConfig(threadRef.environmentId)?.providers.find(
    ({ instanceId }) => instanceId === selection?.instanceId,
  );
  if (!selection || !provider) return null;
  return (
    <View className="min-w-0 shrink flex-row items-center gap-1.5">
      <ProviderIcon provider={provider.driver} iconUrl={provider.iconUrl} size={14} />
      <AppText
        textRole="label"
        className="shrink"
        numberOfLines={1}
        style={{ color: colors.muted }}
      >
        {resolveSubagentMetadata({ model: selection.model, provider }, m).modelLabel}
      </AppText>
    </View>
  );
}

function Row(props: {
  readonly mark: ForkOcticon;
  readonly markColor: string;
  readonly title: string;
  readonly detail?: string | undefined;
  /** Which way the chevron points. A row without one does nothing. */
  readonly turn?: number;
  readonly expanded?: boolean;
  readonly onPress?: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole={props.onPress ? "button" : undefined}
      accessibilityState={props.expanded === undefined ? undefined : { expanded: props.expanded }}
      disabled={!props.onPress}
      className="min-h-[46px] flex-row items-center gap-2.5 border-t px-3.5 py-2 active:opacity-60"
      style={{ borderColor: colors.line }}
      onPress={props.onPress}
    >
      <Octicon name={props.mark} color={props.markColor} />
      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-2">
        <AppText
          textRole="footnote"
          className="max-w-full font-t3-medium"
          style={{ color: colors.fg }}
        >
          {props.title}
        </AppText>
        {props.detail ? (
          <AppText textRole="footnote" className="tabular-nums" style={{ color: colors.muted }}>
            {props.detail}
          </AppText>
        ) : null}
      </View>
      {props.turn === undefined ? null : (
        <Octicon name="chevron" color={colors.muted} turn={props.turn} />
      )}
    </Pressable>
  );
}

function FactRow({
  fact,
  openKey,
}: {
  readonly fact: ForkPullRequestFact;
  readonly openKey: string;
}) {
  const colors = useColors();
  const [open, toggle] = useOpenPart(openKey);
  const { checks } = fact;
  return (
    <>
      <Row
        mark={FORK_FACT_MARKS[fact.tone]}
        markColor={colors[TONES[fact.tone]]}
        title={fact.title}
        detail={fact.detail}
        {...(checks ? { turn: open ? 180 : 0, expanded: open, onPress: toggle } : {})}
      />
      {open && checks ? (
        <View className="pl-10 pr-3.5 py-1" style={{ backgroundColor: colors.inset }}>
          {checks.map(({ name, tone, url }) => (
            <Pressable
              key={name}
              accessibilityRole={url ? "link" : undefined}
              disabled={!url}
              className="min-h-[44px] flex-row items-center gap-2.5 active:opacity-60"
              onPress={() => url && void tryOpenWebLink(url, "pull-request")}
            >
              <Octicon name={FORK_FACT_MARKS[tone]} color={colors[TONES[tone]]} />
              <AppText
                textRole="footnote"
                numberOfLines={1}
                className="min-w-0 flex-1"
                style={{ color: colors.fg }}
              >
                {name}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

/** A taller one opens to its start, so the rows under it stay in reach. */
const DESCRIPTION_HEIGHT = 512;

function Description(props: {
  readonly pr: PullRequestDetail;
  readonly params: PullRequestParams;
  readonly openKey: string;
}) {
  const gt = useGT();
  const colors = useColors();
  const fadeId = `pull-request-fade-${useId().replaceAll(":", "")}`;
  const [full, showFull] = useOpenPart(props.openKey);
  const [tall, setTall] = useState(false);
  const { pr } = props;
  return (
    <View className="border-t" style={{ borderColor: colors.line }}>
      {/* Only a scroll view measures content taller than itself. This one never scrolls. */}
      <ScrollView
        scrollEnabled={false}
        style={full ? undefined : { maxHeight: DESCRIPTION_HEIGHT }}
        onContentSizeChange={(_, height) => setTall(height > DESCRIPTION_HEIGHT)}
      >
        <View className="px-3.5 py-4">
          {pr.body.trim() ? (
            <PullRequestMarkdownRepository params={props.params} changeRequest={pr}>
              <ForkPullRequestDescription body={pr.body} />
            </PullRequestMarkdownRepository>
          ) : (
            <AppText textRole="footnote" style={{ color: colors.muted }}>
              {gt`No description provided.`}
            </AppText>
          )}
        </View>
      </ScrollView>
      {tall && !full ? (
        <View
          pointerEvents="box-none"
          className="absolute inset-x-0 bottom-0 h-28 items-center justify-end pb-2"
        >
          <View pointerEvents="none" className="absolute inset-0">
            <Svg width="100%" height="100%">
              <Defs>
                <LinearGradient id={fadeId} x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0" stopColor={colors.canvas} stopOpacity={0} />
                  <Stop offset="0.6" stopColor={colors.canvas} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height="100%" fill={`url(#${fadeId})`} />
            </Svg>
          </View>
          <Pressable
            accessibilityRole="button"
            className="min-h-[44px] justify-center active:opacity-60"
            onPress={showFull}
          >
            <View
              className="rounded-md border px-3 py-1.5"
              style={{ borderColor: colors.line, backgroundColor: colors.inset }}
            >
              <AppText textRole="label" className="font-t3-medium" style={{ color: colors.fg }}>
                {gt`Show full description`}
              </AppText>
            </View>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function Shell(props: { readonly children: ReactNode }) {
  const colors = useColors();
  return (
    <View
      className="overflow-hidden rounded-xl border"
      style={{ borderColor: colors.line, backgroundColor: colors.canvas }}
    >
      {props.children}
    </View>
  );
}

interface CardProps {
  readonly threadRef: ScopedThreadRef;
  readonly item: Pick<ForkInboxQuestionItem, "requestId" | "questions" | "forkLanding" | "status"> &
    Partial<Pick<ForkInboxQuestionItem, "startedAt" | "forkFollowers">>;
  readonly className?: string;
  /** The pull request ended, here or elsewhere, and the request with it. */
  readonly onClosed?: () => void;
  /** The button that ships it, where it is not among the answers. */
  readonly action?: ReactNode;
}

/**
 * The pull request a request asks to ship, drawn as GitHub draws one. It says how things stand and
 * opens in place for the description. The answer is the question's own. Draws nothing for any other
 * request, and one line once the request has its answer.
 */
export function ForkPullRequestCard(props: CardProps) {
  const { className, ...card } = props;
  const followers = forkFollowersLine(card.item, useMessages());
  if (!card.item.questions[0]?.forkFacts?.pullRequest) return null;
  return (
    <View className={cn("gap-2", className)}>
      <NamedPullRequest {...card} />
      {followers ? (
        <AppText textRole="footnote" className="px-1 text-foreground-muted">
          {followers}
        </AppText>
      ) : null}
    </View>
  );
}

function NamedPullRequest({ threadRef, item, onClosed, action }: Omit<CardProps, "className">) {
  const gt = useGT();
  const m = useMessages();
  const colors = useColors();
  const nowMs = useNowMinuteMs();
  const navigation = useNavigation();
  // Side by side the state, the checks and the repository would each be cut, or break inside a word.
  const isLarge = useWindowDimensions().fontScale >= 1.5;
  const question = item.questions[0]!;
  const { repository, number } = question.forkFacts!.pullRequest!;
  // A question's id is only its version, which other requests have too.
  const openKey = `${item.requestId}:${question.id}`;
  const [open, toggle] = useOpenPart(openKey);
  const pullRequest = useInboxPullRequest(threadRef, item);
  useSettleInboxPullRequest({
    entry: {
      ...threadRef,
      key: item.requestId,
      title: question.forkFacts?.title ?? question.question,
      createdAt: item.startedAt ? DateTime.formatIso(item.startedAt) : "",
    },
    item,
    pullRequest,
    onClosed,
  });
  const params = pullRequest?.params;
  const pr = pullRequest?.pr ?? null;
  const card = pr && forkPullRequestCard(pr, nowMs, m);
  const url = forkInboxPullRequestUrl(question.forkFacts, sourceControlClients);
  const title = pr?.title ?? gt`Pull request`;
  const heading = (
    <>
      {title}{" "}
      <AppText className="font-t3-regular tabular-nums" style={{ color: colors.muted }}>
        {`#${number}`}
      </AppText>
    </>
  );
  const progress = forkPullRequestProgress(item.forkLanding, m);
  const foot = action ? (
    <View className="border-t p-2.5" style={{ borderColor: colors.line }}>
      {action}
    </View>
  ) : null;
  if (progress)
    return (
      <Shell>
        <Pressable
          accessibilityRole="button"
          disabled={!params}
          className="min-h-[44px] flex-row items-center gap-2.5 px-3 py-2 active:opacity-60"
          onPress={() => params && navigation.dispatch(StackActions.push("PullRequest", params))}
        >
          <StateBadge {...progress} />
          {/* The number is its own, so a long title cannot push it off the line. */}
          <View className="min-w-0 flex-1 flex-row gap-1">
            <AppText
              textRole="footnote"
              numberOfLines={1}
              className="shrink font-t3-medium"
              style={{ color: colors.fg }}
            >
              {title}
            </AppText>
            <AppText textRole="footnote" className="tabular-nums" style={{ color: colors.muted }}>
              {`#${number}`}
            </AppText>
          </View>
        </Pressable>
        {foot}
      </Shell>
    );
  const repositoryLink = (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={repository}
      disabled={!url}
      className={cn(
        "min-h-[44px] min-w-[44px] flex-row items-center gap-1.5 active:opacity-60",
        isLarge ? "max-w-full" : open ? "max-w-[64%]" : "-mr-3.5 max-w-[35%] justify-end pr-3.5",
      )}
      onPress={() => url && void tryOpenWebLink(url, "pull-request")}
    >
      <Octicon name="github" color={colors.muted} />
      <AppText
        textRole="caption"
        numberOfLines={1}
        className="shrink"
        style={{ color: colors.muted }}
      >
        {open || isLarge ? repository : repository.split("/").at(-1)}
      </AppText>
    </Pressable>
  );
  return (
    <Shell>
      <Pressable
        accessible={false}
        disabled={!card}
        className="px-3.5 active:opacity-60"
        style={{ backgroundColor: open ? colors.inset : colors.canvas }}
        onPress={toggle}
      >
        <View className="min-h-[44px] flex-row items-start gap-2 pt-3">
          <AppText
            accessibilityRole="header"
            textRole="body"
            className="min-w-0 flex-1 font-t3-semibold"
            style={{ color: colors.fg }}
          >
            {heading}
          </AppText>
          {card ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Description, checks and files`}
              accessibilityState={{ expanded: open }}
              className="-mr-3.5 -mt-3 h-[44px] w-[44px] items-center justify-center"
              onPress={toggle}
            >
              <Octicon name="chevron" color={colors.muted} turn={open ? 180 : 0} />
            </Pressable>
          ) : null}
        </View>
        <View className={cn("min-h-[44px] flex-row items-center gap-x-3", isLarge && "flex-wrap")}>
          {card ? (
            <>
              <StateBadge state={card.state} label={card.stateLabel} />
              <View
                className={cn("min-w-0 gap-1 py-1.5", isLarge ? "max-w-full shrink" : "flex-1")}
              >
                {forkPullRequestSummary(card, true).map((fact) => (
                  <View key={fact.id} className="max-w-full flex-row items-center gap-1.5">
                    <Octicon
                      name={FORK_FACT_MARKS[fact.tone]}
                      color={colors[TONES[fact.tone]]}
                      size={14}
                    />
                    <AppText
                      textRole="label"
                      numberOfLines={2}
                      className={cn("shrink", fact.tone !== "good" && "font-t3-semibold")}
                      style={{ color: fact.tone === "bad" ? colors.bad : colors.fg }}
                    >
                      {fact.label}
                    </AppText>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <AppText
              accessibilityLiveRegion="polite"
              textRole="label"
              className="flex-1"
              style={{ color: colors.muted }}
            >
              {!pullRequest || pullRequest.failed
                ? gt`T3 can’t read this pull request here`
                : gt`Checking pull request…`}
            </AppText>
          )}
          {open && card
            ? !card.author && (
                <AppText
                  textRole="caption"
                  className="tabular-nums"
                  style={{ color: colors.muted }}
                >
                  {card.when}
                </AppText>
              )
            : repositoryLink}
        </View>
        {open && pr && card ? (
          <View>
            {card.author && (
              <View className="flex-row items-center gap-1.5 pb-2">
                {/* Keep the initial underneath if the remote image fails to load. */}
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <PullRequestAvatar actor={{ ...card.author, avatarUrl: null }} size={18} />
                  {card.author.avatarUrl ? (
                    <View className="absolute inset-0">
                      <PullRequestAvatar actor={card.author} size={18} />
                    </View>
                  ) : null}
                </View>
                <AppText
                  textRole="label"
                  className="shrink font-t3-medium"
                  numberOfLines={1}
                  style={{ color: colors.fg }}
                >
                  {card.author.login}
                </AppText>
                <AppText
                  textRole="caption"
                  className="tabular-nums"
                  style={{ color: colors.muted }}
                >
                  {card.when}
                </AppText>
              </View>
            )}
            <View className="flex-row items-center gap-1.5">
              <Branch name={pr.baseBranch} className="max-w-[40%]" />
              <AppText textRole="label" style={{ color: colors.muted }}>
                ←
              </AppText>
              <Branch name={pr.headBranch} className="min-w-0 shrink" />
            </View>
            <View className="flex-row items-center justify-between gap-2">
              {repositoryLink}
              <Agent threadRef={threadRef} />
            </View>
          </View>
        ) : null}
      </Pressable>
      {open && pr && card && params ? (
        <>
          <Description pr={pr} params={params} openKey={`${openKey}:description`} />
          {card.facts.map((fact) => (
            <FactRow key={fact.id} fact={fact} openKey={`${openKey}:${fact.id}`} />
          ))}
          <Row
            mark="files"
            markColor={colors.muted}
            title={gt`Files changed`}
            turn={-90}
            onPress={() =>
              navigation.dispatch(StackActions.push("PullRequestFile", { ...params, path: "" }))
            }
          />
        </>
      ) : null}
      {foot}
    </Shell>
  );
}
