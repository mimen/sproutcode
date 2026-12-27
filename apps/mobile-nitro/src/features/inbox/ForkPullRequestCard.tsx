import { useAtomValue } from "@effect/atom-react";
import { minuteTick } from "@t3tools/client-runtime/clock";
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
  forkPullRequestCard,
  forkPullRequestProgress,
  forkPullRequestSummary,
} from "@t3tools/client-runtime/state/fork-inbox-pull-request";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import { resolveSubagentMetadata } from "@t3tools/client-runtime/state/subagent-display";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { forkInboxPullRequestUrl } from "@t3tools/contracts/forkInboxPullRequest";
import type { PullRequestDetail } from "@t3tools/contracts/pullRequest";
import { themeColorWithAlpha } from "@t3tools/shared/mobileTheme";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";
import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import { type ComponentProps, type ReactNode, useMemo, useSyncExternalStore } from "react";
import { Image, Text, View } from "nitro-ui-renderer";

import monoFont from "../../assets/fonts/MesloLGS-NF-Regular.ttf";
import { useMessages } from "../../i18n/messages.ts";
import { openUrl } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { serverEnvironment } from "../../state/server.ts";
import { environmentThreadShells } from "../../state/threads.ts";
import { Pressable } from "../../ui/Pressable.tsx";
import { svgImageLoaderFor } from "../../ui/RemoteImage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { ForgeChangeRequest, ForgeMarkdown, ForgeMediaContext } from "../forge/ForgeMarkdown.tsx";
import { ForkForgeWidth } from "../forge/ForkForgeWidth.tsx";
import { ProviderIcon } from "../modelPicker/ProviderIcon.tsx";
import { Avatar } from "../pull-requests/PullRequestUI.tsx";
import type { PullRequestParams } from "../pull-requests/pullRequestDiff.ts";
import { useTimelineEmbedWidth } from "../thread/embedWidth.ts";
import { useInboxPullRequest, useSettleInboxPullRequest } from "./useInboxPullRequest.ts";

const useColors = () => FORK_GITHUB_COLORS[useTheme().appearance];

const PADDING = 14;
const TONES = { good: "good", bad: "bad", wait: "wait", warn: "wait", none: "muted" } as const;
/** What is unfolded. A cell that scrolls out of a list loses its own state. */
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
  const turn = props.turn ? ` transform="rotate(${props.turn} 8 8)"` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="${FORK_OCTICONS[props.name]}"${turn}/></svg>`;
  return (
    <Image
      image={svgImageLoaderFor(`data:image/svg+xml,${svg}`, 48)}
      resizeMode="contain"
      layout={{ width: size, height: size }}
      style={{ tintColor: props.color }}
    />
  );
}

/** Text that wraps, which this renderer's Text does only when told. */
function Words(props: {
  readonly children: string;
  readonly color: string;
  readonly size?: number;
  readonly weight?: "medium" | "semibold";
  readonly lines?: number;
  readonly layout?: ComponentProps<typeof View>["layout"];
}) {
  const size = props.size ?? 13;
  return (
    <Text
      fontSize={size}
      lineHeight={Math.round(size * 1.4)}
      color={props.color}
      numberOfLines={props.lines ?? 0}
      {...(props.weight ? { fontWeight: props.weight } : {})}
      {...(props.layout ? { layout: props.layout } : {})}
    >
      {props.children}
    </Text>
  );
}

const Line = () => <View layout={{ height: 1 }} style={{ background: useColors().line }} />;

function StateBadge({ state, icon, label }: ForkPullRequestBadge) {
  const colors = useColors();
  const shipping = icon === "running";
  return (
    <View
      layout={{
        minHeight: 24,
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: 10,
        flexShrink: 0,
        borderWidth: shipping ? 1 : 0,
      }}
      style={{
        background: shipping ? colors.inset : colors[state],
        cornerRadius: 12,
        borderColor: colors.line,
      }}
    >
      <Octicon name={icon ?? state} color={shipping ? colors.wait : "#ffffff"} size={14} />
      <Words lines={1} weight="medium" color={shipping ? colors.fg : "#ffffff"}>
        {label}
      </Words>
    </View>
  );
}

function Branch(props: {
  readonly name: string;
  readonly layout: ComponentProps<typeof View>["layout"];
}) {
  const colors = useColors();
  return (
    <View
      layout={{ paddingHorizontal: 6, paddingVertical: 2, ...props.layout }}
      style={{ background: colors.tag, cornerRadius: 6 }}
    >
      <Text font={monoFont} fontSize={12} lineHeight={17} color={colors.link} numberOfLines={1}>
        {props.name}
      </Text>
    </View>
  );
}

/** The agent that asks, by its model. */
function Agent({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const m = useMessages();
  const colors = useColors();
  const selection = useAtomValue(
    environmentThreadShells.threadShellAtom(threadRef),
    (thread) => thread?.modelSelection,
  );
  const provider = useAtomValue(
    serverEnvironment.configValueAtom(threadRef.environmentId),
  )?.providers.find(({ instanceId }) => instanceId === selection?.instanceId);
  if (!selection || !provider) return null;
  return (
    <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <ProviderIcon driver={provider.driver} iconUrl={provider.iconUrl} size={14} />
      <Words color={colors.muted}>
        {resolveSubagentMetadata({ model: selection.model, provider }, m).modelLabel}
      </Words>
    </View>
  );
}

const ROW = {
  flexDirection: "row",
  alignItems: "center",
  gap: 10,
  minHeight: 48,
  paddingHorizontal: PADDING,
  paddingVertical: 8,
} as const;

function Row(props: {
  readonly mark: ForkOcticon;
  readonly markColor: string;
  readonly title: string;
  readonly detail?: string | undefined;
  /** Which way the chevron points. A row without one does nothing. */
  readonly turn?: number;
  readonly onPress?: () => void;
}) {
  const colors = useColors();
  const { onPress } = props;
  const words = (
    <>
      <Octicon name={props.mark} color={props.markColor} />
      <View
        layout={{
          flex: 1,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: 8,
        }}
      >
        <Words size={14} weight="medium" color={colors.fg}>
          {props.title}
        </Words>
        {props.detail ? (
          <Words size={14} color={colors.muted}>
            {props.detail}
          </Words>
        ) : null}
      </View>
      {props.turn === undefined ? null : (
        <Octicon name="chevron" color={colors.muted} turn={props.turn} />
      )}
    </>
  );
  return (
    <View>
      <Line />
      {onPress ? (
        <Pressable onPress={onPress} layout={ROW}>
          {words}
        </Pressable>
      ) : (
        <View layout={ROW}>{words}</View>
      )}
    </View>
  );
}

function FactRow(props: { readonly fact: ForkPullRequestFact; readonly openKey: string }) {
  const { fact } = props;
  const colors = useColors();
  const [open, toggle] = useOpenPart(props.openKey);
  const { checks } = fact;
  return (
    <>
      <Row
        mark={FORK_FACT_MARKS[fact.tone]}
        markColor={colors[TONES[fact.tone]]}
        title={fact.title}
        detail={fact.detail}
        {...(checks ? { turn: open ? 180 : 0, onPress: toggle } : {})}
      />
      {open && checks ? (
        <View
          layout={{ paddingLeft: 40, paddingRight: PADDING, paddingVertical: 4 }}
          style={{ background: colors.inset }}
        >
          {checks.map(({ name, tone, url }) => (
            <Pressable
              key={name}
              disabled={!url}
              onPress={() => url && openUrl(url)}
              layout={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}
            >
              <Octicon name={FORK_FACT_MARKS[tone]} color={colors[TONES[tone]]} />
              <Words size={14} lines={1} color={colors.fg} layout={{ flex: 1 }}>
                {name}
              </Words>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

/** Long ones open to their start, so the rows under them stay in reach. Nitro cannot measure one first. */
const LONG_DESCRIPTION = 700;
const DESCRIPTION_HEIGHT = 512;

function Description(props: {
  readonly pr: PullRequestDetail;
  readonly params: PullRequestParams;
  readonly openKey: string;
}) {
  const m = useMessages();
  const colors = useColors();
  const { pr, params } = props;
  const [full, showFull] = useOpenPart(props.openKey);
  const cut = pr.body.length > LONG_DESCRIPTION && !full;
  const width = useTimelineEmbedWidth() - 2 * (PADDING + 1);
  const media = useMemo(
    () => ({
      environmentId: params.environmentId,
      cwd: pr.workspaceRoot,
      repository: params.repository,
    }),
    [params.environmentId, params.repository, pr.workspaceRoot],
  );
  return (
    <View>
      <Line />
      <View
        layout={
          cut
            ? { maxHeight: DESCRIPTION_HEIGHT, overflow: "hidden" }
            : { maxHeight: undefined, overflow: "visible" }
        }
      >
        <View layout={{ paddingHorizontal: PADDING, paddingTop: 16, paddingBottom: 20 }}>
          {pr.body.trim() ? (
            <ForgeChangeRequest changeRequest={pr}>
              <ForgeMediaContext value={media}>
                <ForkForgeWidth value={width}>
                  <ForgeMarkdown text={pr.body} />
                </ForkForgeWidth>
              </ForgeMediaContext>
            </ForgeChangeRequest>
          ) : (
            <Words size={14} color={colors.muted}>
              {m(msg("No description provided."))}
            </Words>
          )}
        </View>
      </View>
      {cut ? (
        <View
          isUserInteractionEnabled={false}
          layout={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 112 }}
          style={{
            background: {
              type: "linear-gradient",
              colors: [themeColorWithAlpha(colors.canvas, 0), colors.canvas],
              locations: [0, 0.6],
              start: { x: 0.5, y: 0 },
              end: { x: 0.5, y: 1 },
            },
          }}
        />
      ) : null}
      {cut ? (
        <Pressable
          onPress={showFull}
          layout={{
            position: "absolute",
            bottom: 8,
            alignSelf: "center",
            justifyContent: "center",
            minHeight: 44,
          }}
        >
          <View
            layout={{ paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1 }}
            style={{ background: colors.inset, borderColor: colors.line, cornerRadius: 6 }}
          >
            <Words weight="medium" color={colors.fg}>
              {m(msg("Show full description"))}
            </Words>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

function Shell(props: { readonly children: ReactNode }) {
  const colors = useColors();
  return (
    <View
      layout={{ borderWidth: 1, overflow: "hidden" }}
      style={{ background: colors.canvas, borderColor: colors.line, cornerRadius: 12 }}
    >
      {props.children}
    </View>
  );
}

interface CardProps {
  readonly threadRef: ScopedThreadRef;
  readonly item: Pick<ForkInboxQuestionItem, "requestId" | "questions" | "forkLanding" | "status"> &
    Partial<Pick<ForkInboxQuestionItem, "startedAt">>;
  /** The pull request ended, here or elsewhere, and the request with it. */
  readonly onClosed?: () => void;
}

/**
 * The pull request a request asks to ship, drawn as GitHub draws one. It says how things stand and
 * opens in place for the description. The answer is the question's own. Draws nothing for any other
 * request, and one line once the request has its answer.
 */
export function ForkPullRequestCard(props: CardProps) {
  return props.item.questions[0]?.forkFacts?.pullRequest ? <NamedPullRequest {...props} /> : null;
}

function NamedPullRequest({ threadRef, item, onClosed }: CardProps) {
  const m = useMessages();
  const colors = useColors();
  const minute = useSyncExternalStore(minuteTick.subscribe, minuteTick.getSnapshot);
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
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
  const card = pr && forkPullRequestCard(pr, Date.parse(`${minute}:00Z`), m);
  const url = forkInboxPullRequestUrl(question.forkFacts, sourceControlClients);
  const title = pr?.title ?? m(msg("Pull request"));
  const progress = forkPullRequestProgress(item.forkLanding, m);
  if (progress)
    return (
      <Shell>
        <Pressable
          disabled={!params}
          onPress={() => params && navigation.push("PullRequest", params)}
          layout={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            minHeight: 44,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        >
          <StateBadge {...progress} />
          <View layout={{ flex: 1, flexDirection: "row", gap: 5 }}>
            <Words size={14} weight="medium" lines={1} color={colors.fg} layout={{ flexShrink: 1 }}>
              {title}
            </Words>
            <Words size={14} color={colors.muted}>{`#${number}`}</Words>
          </View>
        </Pressable>
      </Shell>
    );
  const repositoryLink = (
    <Pressable
      accessibilityTitle={repository}
      disabled={!url}
      onPress={() => url && openUrl(url)}
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minWidth: 44,
        minHeight: 44,
        maxWidth: open ? "64%" : "35%",
      }}
    >
      <Octicon name="github" color={colors.muted} />
      <Words size={12} lines={1} color={colors.muted} layout={{ flexShrink: 1 }}>
        {open ? repository : repository.split("/").at(-1)!}
      </Words>
    </Pressable>
  );
  return (
    <Shell>
      <Pressable
        disabled={!card}
        onPress={toggle}
        layout={{ paddingHorizontal: PADDING }}
        style={{ background: open ? colors.inset : colors.canvas }}
      >
        <View layout={{ flexDirection: "row", alignItems: "flex-start", minHeight: 44 }}>
          {/* A Text has one color here, so the number is its own, after the title's last line. */}
          <View
            layout={{
              flex: 1,
              flexDirection: "row",
              flexWrap: "wrap",
              columnGap: 5,
              paddingTop: 12,
            }}
          >
            <Words size={16} weight="semibold" color={colors.fg}>
              {title}
            </Words>
            <Words size={16} color={colors.muted}>{`#${number}`}</Words>
          </View>
          {card ? (
            <Pressable
              accessibilityTitle={m(msg("Description, checks and files"))}
              onPress={toggle}
              layout={{
                width: 44,
                height: 44,
                marginRight: -PADDING,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Octicon name="chevron" color={colors.muted} turn={open ? 180 : 0} />
            </Pressable>
          ) : null}
        </View>
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
          {card ? (
            <>
              <StateBadge state={card.state} label={card.stateLabel} />
              <View layout={{ flex: 1, gap: 4, paddingVertical: 6 }}>
                {forkPullRequestSummary(card, true).map((fact) => (
                  <View
                    key={fact.id}
                    layout={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      maxWidth: "100%",
                    }}
                  >
                    <Octicon
                      name={FORK_FACT_MARKS[fact.tone]}
                      color={colors[TONES[fact.tone]]}
                      size={14}
                    />
                    <Words
                      lines={2}
                      {...(fact.tone === "good" ? {} : { weight: "semibold" })}
                      color={fact.tone === "bad" ? colors.bad : colors.fg}
                      layout={{ flexShrink: 1 }}
                    >
                      {fact.label}
                    </Words>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <Words color={colors.muted} layout={{ flex: 1 }}>
              {!pullRequest || pullRequest.failed
                ? m(msg("T3 can’t read this pull request here"))
                : m(msg("Checking pull request…"))}
            </Words>
          )}
          {open && card
            ? !card.author && (
                <Words size={12} color={colors.muted}>
                  {card.when}
                </Words>
              )
            : repositoryLink}
        </View>
        {open && pr && card ? (
          <View>
            {card.author && (
              <View
                layout={{ flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 8 }}
              >
                {/* Keep the initial underneath if the remote image fails to load. */}
                <View layout={{ width: 18, height: 18 }}>
                  <Avatar actor={{ ...card.author, avatarUrl: null }} size={18} />
                  {card.author.avatarUrl ? (
                    <View layout={{ position: "absolute", top: 0, left: 0 }}>
                      <Avatar actor={card.author} size={18} />
                    </View>
                  ) : null}
                </View>
                <Words lines={1} weight="medium" color={colors.fg} layout={{ flexShrink: 1 }}>
                  {card.author.login}
                </Words>
                <Words size={12} color={colors.muted}>
                  {card.when}
                </Words>
              </View>
            )}
            <View layout={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Branch name={pr.baseBranch} layout={{ maxWidth: "40%" }} />
              <Words color={colors.muted}>←</Words>
              <Branch name={pr.headBranch} layout={{ flexShrink: 1 }} />
            </View>
            <View
              layout={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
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
            title={m(msg("Files changed"))}
            turn={-90}
            onPress={() => navigation.push("PullRequestDiff", params)}
          />
        </>
      ) : null}
    </Shell>
  );
}
