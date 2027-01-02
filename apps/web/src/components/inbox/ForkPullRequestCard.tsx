import { useAtomValue } from "@effect/atom-react";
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
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatModelSlugName } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import { useGT, useMessages } from "gt-react";
import { type CSSProperties, type ReactNode, useId, useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import { rightPanelHostRef, useRightPanelStore } from "../../rightPanelStore";
import { useThreadShell } from "../../state/entities";
import { providersIgnoringCheckedAtAtom } from "../../state/server";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { PullRequestActorLabel } from "../pullRequest/pullRequestPresentation";
import { PullRequestMarkdown } from "../pullRequest/PullRequestMarkdown";
import {
  type InboxPullRequest,
  useInboxPullRequest,
  useSettleInboxPullRequest,
} from "./useInboxPullRequest";

/** GitHub's colors in both themes. `light-dark()` follows the color scheme the app sets. */
const palette = Object.fromEntries(
  Object.entries(FORK_GITHUB_COLORS.light).map(([name, light]) => [
    `--gh-${name}`,
    `light-dark(${light}, ${FORK_GITHUB_COLORS.dark[name as keyof typeof FORK_GITHUB_COLORS.dark]})`,
  ]),
) as CSSProperties;

const TONES = {
  good: "text-(--gh-good)",
  bad: "text-(--gh-bad)",
  wait: "text-(--gh-wait)",
  warn: "text-(--gh-wait)",
  none: "text-(--gh-muted)",
};
const PILLS = {
  open: "bg-(--gh-open)",
  draft: "bg-(--gh-draft)",
  merged: "bg-(--gh-merged)",
  closed: "bg-(--gh-closed)",
};

function StateBadge({ state, icon, label }: ForkPullRequestBadge) {
  const shipping = icon === "running";
  return (
    <span
      className={cn(
        "inline-flex min-h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        shipping
          ? "bg-(--gh-inset) ring-1 ring-inset ring-(--gh-line)"
          : [PILLS[state], "text-white"],
      )}
    >
      <Octicon name={icon ?? state} className={cn("size-3.5", shipping && TONES.wait)} />
      {label}
    </span>
  );
}

function Octicon({ name, className }: { name: ForkOcticon; className?: string | undefined }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      fill="currentColor"
      className={cn("size-4 shrink-0", className)}
    >
      <path d={FORK_OCTICONS[name]} />
    </svg>
  );
}

const Branch = ({ children }: { children: string }) => (
  <span
    dir="ltr"
    className="min-w-0 truncate rounded-md bg-(--gh-tag) px-1.5 py-0.5 font-mono text-xs text-(--gh-link)"
  >
    {children}
  </span>
);

/** The agent that asks, by its model. */
function Agent({ threadRef }: { threadRef: ScopedThreadRef }) {
  const selection = useThreadShell(threadRef)?.modelSelection;
  const providers = useAtomValue(providersIgnoringCheckedAtAtom(threadRef.environmentId));
  const entry = deriveProviderInstanceEntries(providers).find(
    ({ instanceId }) => instanceId === selection?.instanceId,
  );
  if (!selection || !entry) return null;
  const model = entry.models.find(({ slug }) => slug === selection.model);
  return (
    <span className="ms-auto inline-flex min-w-0 items-center gap-1.5">
      <ProviderInstanceIcon
        driverKind={entry.driverKind}
        displayName={entry.displayName}
        size="compact"
      />
      {model
        ? getTriggerDisplayModelName(model, entry.driverKind)
        : formatModelSlugName(selection.model)}
    </span>
  );
}

const rowClass =
  "flex min-h-11 w-full items-center gap-2.5 border-t border-(--gh-line) px-4 py-2 text-start text-sm";
const pressable =
  "hover:bg-(--gh-inset) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--gh-link)";

function FactRow({ fact }: { fact: ForkPullRequestFact }) {
  const [open, setOpen] = useState(false);
  const words = (
    <>
      <Octicon name={FORK_FACT_MARKS[fact.tone]} className={TONES[fact.tone]} />
      <span className="min-w-0 font-medium wrap-anywhere">{fact.title}</span>
      {fact.detail && (
        <span className="shrink-0 text-(--gh-muted) tabular-nums">{fact.detail}</span>
      )}
    </>
  );
  if (!fact.checks) return <div className={rowClass}>{words}</div>;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        className={cn(rowClass, pressable)}
        onClick={() => setOpen(!open)}
      >
        {words}
        <Octicon name="chevron" className={cn("ms-auto text-(--gh-muted)", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="bg-(--gh-inset) py-1.5 pe-4 ps-10 text-sm">
          {fact.checks.map((check) => (
            <li key={check.name} className="flex min-h-8 items-center gap-2.5">
              <Octicon name={FORK_FACT_MARKS[check.tone]} className={TONES[check.tone]} />
              {check.url ? (
                <a
                  href={check.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 truncate hover:text-(--gh-link) hover:underline"
                >
                  {check.name}
                </a>
              ) : (
                <span className="min-w-0 truncate">{check.name}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Long ones open to their start, so the rows under them stay in reach. */
const LONG_DESCRIPTION = 700;

function Description({
  pullRequest,
  body,
  cwd,
}: {
  pullRequest: InboxPullRequest;
  body: string;
  cwd: string;
}) {
  const gt = useGT();
  const long = body.length > LONG_DESCRIPTION;
  const [full, setFull] = useState(false);
  const cut = long && !full;
  return (
    <div className="relative border-t border-(--gh-line)">
      <div className={cn("px-4 pt-4 pb-5 text-sm", cut && "max-h-144 overflow-hidden")}>
        {body.trim() ? (
          <PullRequestMarkdown
            text={body}
            cwd={cwd}
            environmentId={pullRequest.target.environmentId}
            className="[&_table:has(img)]:w-full [&_table:has(img):has(th:nth-child(2):last-child)]:table-fixed [&_table:has(img)_:is(td,th):last-child]:pe-0 [&_table:has(img)_td]:align-top [&_:is(h1,h2,h3)]:border-b [&_:is(h1,h2,h3)]:border-(--gh-line) [&_:is(h1,h2,h3)]:pb-1.5 [&_:is(h1,h2,h3)]:text-base [&_:is(h1,h2,h3)]:font-semibold [&_:not(pre)>code]:rounded-md [&_:not(pre)>code]:bg-(--gh-code)"
          />
        ) : (
          <p className="text-(--gh-muted) italic">{gt`No description provided.`}</p>
        )}
      </div>
      {cut && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center bg-linear-to-t from-(--gh-canvas) from-40% to-transparent pt-12 pb-3">
          <button
            type="button"
            className={cn(
              "rounded-md border border-(--gh-line) bg-(--gh-inset) px-3 py-1 text-xs font-medium",
              pressable,
            )}
            onClick={() => setFull(true)}
          >
            {gt`Show full description`}
          </button>
        </div>
      )}
    </div>
  );
}

const shell =
  "@container min-w-0 overflow-hidden rounded-xl border border-(--gh-line) bg-(--gh-canvas) text-(--gh-fg)";

type CardItem = Pick<
  ForkInboxQuestionItem,
  "requestId" | "questions" | "forkLanding" | "forkFollowers"
> & {
  readonly status: ForkInboxQuestionItem["status"];
  readonly startedAt?: ForkInboxQuestionItem["startedAt"] | undefined;
  readonly updatedAt?: ForkInboxQuestionItem["updatedAt"] | undefined;
};

/**
 * The pull request a request asks to ship, drawn as GitHub draws one. It says how things stand and
 * opens in place for the description. The answer is the question's own. Draws nothing for any other
 * request, and one line once the request has its answer.
 */
export function ForkPullRequestCard(props: {
  threadRef: ScopedThreadRef;
  item: CardItem;
  onToggle?: () => void;
  /** The pull request ended, here or elsewhere, and the request with it. */
  onClosed?: (() => void) | undefined;
  /** The button that ships it, where it is not among the answers. */
  action?: ReactNode;
}) {
  const followers = forkFollowersLine(props.item, useMessages());
  if (!props.item.questions[0]?.forkFacts?.pullRequest) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <NamedPullRequest {...props} />
      {followers && (
        <p dir="auto" className="px-1 text-xs text-muted-foreground wrap-anywhere">
          {followers}
        </p>
      )}
    </div>
  );
}

function NamedPullRequest({
  threadRef,
  item,
  onToggle,
  onClosed,
  action,
}: Parameters<typeof ForkPullRequestCard>[0]) {
  const gt = useGT();
  const m = useMessages();
  const nowMs = Date.parse(`${useNowMinute()}:00.000Z`);
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const question = item.questions[0]!;
  const { repository, number } = question.forkFacts!.pullRequest!;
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
  const shown = pullRequest?.current ?? null;
  const card = shown && forkPullRequestCard(shown, nowMs, m);
  const view = (detailTab?: "code") => {
    if (!pullRequest) return;
    const { environmentId, reference, url } = pullRequest.target;
    useRightPanelStore.getState().openPullRequest(rightPanelHostRef(threadRef), {
      ...(environmentId === threadRef.environmentId ? {} : { environmentId }),
      projectId: reference.projectId,
      repository: reference.repository,
      number: reference.number,
      ...(reference.host ? { host: reference.host } : {}),
      url,
      ...(detailTab ? { detailTab } : {}),
    });
  };
  const title = shown?.title ?? gt`Pull request`;
  const heading = (
    <>
      {title}
      {"\u00a0"}
      <span className="font-normal text-(--gh-muted) tabular-nums">#{number}</span>
    </>
  );
  const progress = forkPullRequestProgress(item.forkLanding, m);
  const foot = action && (
    <div className="flex items-center justify-end gap-1.5 border-t border-(--gh-line) p-2">
      {action}
    </div>
  );
  if (progress)
    return (
      <div style={palette} className={shell}>
        <button
          type="button"
          disabled={!pullRequest}
          className={cn(
            "flex min-h-10 w-full items-center gap-2.5 px-3 text-start text-sm",
            pressable,
          )}
          onClick={() => view()}
        >
          <StateBadge {...progress} />
          <span className="min-w-0 truncate font-medium">{title}</span>
          <span className="shrink-0 text-(--gh-muted) tabular-nums">#{number}</span>
        </button>
        {foot}
      </div>
    );
  const unreadable = pullRequest === null;
  return (
    <section
      data-pull-request-card=""
      aria-label={`${title} #${number}`}
      style={palette}
      className={shell}
    >
      <div className={cn("relative px-4 py-3", open && "bg-(--gh-inset)")}>
        {card && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            aria-label={gt`Description, checks and files`}
            className={cn("absolute inset-0", pressable)}
            onClick={() => {
              onToggle?.();
              setOpen(!open);
            }}
          />
        )}
        <div className="pointer-events-none relative flex flex-col gap-2.5">
          <div className="flex items-start gap-3">
            <h3
              dir="auto"
              className="min-w-0 flex-1 text-base leading-6 font-semibold wrap-anywhere"
            >
              {heading}
            </h3>
            {card && (
              <Octicon
                name="chevron"
                className={cn("mt-1 text-(--gh-muted)", open && "rotate-180")}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            {card ? (
              <>
                <StateBadge state={card.state} label={card.stateLabel} />
                {forkPullRequestSummary(card).map((fact, index) => (
                  <span
                    key={fact.id}
                    className={cn(
                      "inline-flex min-w-0 max-w-full items-center gap-1.5 @md:max-w-[42%]",
                      index > 0 && fact.tone === "good" && "@max-xl:hidden",
                      fact.tone !== "good" && "font-semibold",
                      fact.tone === "bad" && TONES.bad,
                    )}
                  >
                    <Octicon
                      name={FORK_FACT_MARKS[fact.tone]}
                      className={cn("size-3.5", TONES[fact.tone])}
                    />
                    <span className="truncate">{fact.label}</span>
                  </span>
                ))}
              </>
            ) : (
              <span role="status" className="text-(--gh-muted)">
                {unreadable || pullRequest.failed
                  ? gt`T3 can’t read this pull request here`
                  : gt`Checking pull request…`}
              </span>
            )}
            <a
              href={pullRequest?.target.url ?? `https://github.com/${repository}/pull/${number}`}
              target="_blank"
              rel="noreferrer"
              className="pointer-events-auto ms-auto inline-flex min-w-0 max-w-[36%] items-center gap-1.5 text-(--gh-muted) hover:text-(--gh-link) hover:underline"
            >
              <Octicon name="github" />
              <span dir="ltr" className={cn("truncate", !open && "@max-md:sr-only")}>
                {repository}
              </span>
            </a>
            {card && (
              <span
                className={cn(
                  "inline-flex min-w-0 max-w-full items-center gap-2 border-s border-(--gh-line) ps-4 text-(--gh-muted)",
                  !open && !card.author && "@max-xl:hidden",
                )}
              >
                {card.author && (
                  <PullRequestActorLabel
                    actor={card.author}
                    className={cn("max-w-36", !open && "@max-md:max-w-4 @max-md:overflow-hidden")}
                    tooltip={false}
                  />
                )}
                <span
                  className={cn("shrink-0 tabular-nums", !open && card.author && "@max-2xl:hidden")}
                >
                  {card.when}
                </span>
              </span>
            )}
          </div>
          {open && shown && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-(--gh-muted)">
              <span dir="ltr" className="inline-flex min-w-0 items-center gap-1.5">
                <Branch>{shown.baseBranch}</Branch>
                <span aria-hidden>←</span>
                <Branch>{shown.headBranch}</Branch>
              </span>
              <Agent threadRef={threadRef} />
            </div>
          )}
        </div>
      </div>
      {open && shown && card && (
        <div id={bodyId}>
          <Description pullRequest={pullRequest!} body={shown.body} cwd={shown.workspaceRoot} />
          {card.facts.map((fact) => (
            <FactRow key={fact.id} fact={fact} />
          ))}
          <button type="button" className={cn(rowClass, pressable)} onClick={() => view("code")}>
            <Octicon name="files" className="text-(--gh-muted)" />
            <span className="font-medium">{gt`Files changed`}</span>
            <Octicon
              name="chevron"
              className="ms-auto -rotate-90 text-(--gh-muted) rtl:rotate-90"
            />
          </button>
        </div>
      )}
      {foot}
    </section>
  );
}
