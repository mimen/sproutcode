// A made-up GitHub with one pull request, acme/lantern-shop#12, for jobs that show a loaded card.
// Loaded into the server before it starts (`--import`). Nothing for github.com leaves this machine:
// what it has no answer to fails.
const real = globalThis.fetch;
const HEAD = "0d4b0f79e2ce58761c0da328051489be04fa6254";
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
// GitHub allows no two hyphens in a row, so this is nobody's name. Every other one may be somebody's,
// and a client would fetch that person's photo. The picture is drawn here for the same reason.
const LOGIN = "made--up";
const PICTURE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Crect width='8' height='8' fill='%23708090'/%3E%3C/svg%3E";
const person = { __typename: "User", id: "U_1", login: LOGIN, name: "Made Up", avatarUrl: PICTURE };
const page = (nodes) => ({
  nodes,
  totalCount: nodes.length,
  pageInfo: { hasNextPage: false, endCursor: null },
});
const check = (name, at) => ({
  __typename: "CheckRun",
  id: `CR_${name}`,
  name,
  status: "COMPLETED",
  conclusion: "SUCCESS",
  startedAt: ago(at + 0.1),
  completedAt: ago(at),
  detailsUrl: `https://github.com/acme/lantern-shop/actions/runs/${name.length}`,
  isRequired: true,
  pendingDeploymentRequest: null,
  checkSuite: {
    workflowRun: { event: "pull_request", runNumber: 7, workflow: { id: "W_1", name: "CI" } },
  },
});
const rollup = {
  state: "SUCCESS",
  contexts: page([check("Test", 2), check("Lint", 2), check("Types", 2)]),
};
const rules = { refUpdateRule: null, rules: page([]) };
const pullRequest = {
  number: 12,
  title: "Show guests who used their link",
  url: "https://github.com/acme/lantern-shop/pull/12",
  body: "Guests see the first name and last initial of everyone who signed up with their link, under their points.\n\nTried in the browser with 0, 1 and 40 friends.",
  state: "OPEN",
  isDraft: false,
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
  viewerCanUpdateBranch: false,
  reviewDecision: null,
  additions: 86,
  deletions: 4,
  changedFiles: 3,
  createdAt: ago(5),
  updatedAt: ago(2),
  mergedAt: null,
  mergeCommit: null,
  mergedBy: null,
  closedAt: null,
  headRefName: "feat/referral-list",
  baseRefName: "main",
  headRefOid: HEAD,
  isCrossRepository: false,
  maintainerCanModify: false,
  headRepositoryOwner: { __typename: "Organization", login: "acme" },
  headRepository: {
    name: "lantern-shop",
    nameWithOwner: "acme/lantern-shop",
    viewerPermission: "WRITE",
  },
  headRef: { id: "REF_1" },
  author: person,
  autoMergeRequest: null,
  viewerCanUpdate: true,
  viewerDidAuthor: false,
  reviewRequests: page([]),
  latestReviews: page([]),
  latestOpinionatedReviews: page([]),
  labels: page([]),
  mergeQueueRemovals: page([]),
  isInMergeQueue: false,
  mergeQueueEntry: null,
  stack: null,
  stackEntry: null,
  baseRef: { compare: { behindBy: 0 }, ...rules },
  potentialMergeCommit: null,
  statusCheckRollup: rollup,
  commits: page([{ commit: { checkSuites: page([]), statusCheckRollup: rollup } }]),
};
const repository = {
  mergeCommitAllowed: true,
  squashMergeAllowed: true,
  rebaseMergeAllowed: true,
  autoMergeAllowed: false,
  viewerPermission: "WRITE",
  defaultBranchRef: { name: "main", ...rules },
  pullRequest,
  pullRequests: page([]),
};
const answer = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

globalThis.fetch = async (input, init) => {
  const url = new URL(String(input?.url ?? input));
  if (!/(^|\.)github(usercontent)?\.com$/.test(url.hostname)) return real(input, init);
  if (url.pathname === "/user") return answer({ login: LOGIN, id: 1, name: "Made Up" });
  if (url.pathname !== "/graphql") return answer({ message: "made up" }, 404);
  const { query = "" } = await new Response(init?.body ?? "{}").json();
  const names = [...new Set(query.match(/(?:_\d+_)?repository(?=:repository\(|\()/g) ?? [])];
  return answer({
    data: {
      rateLimit: { cost: 1 },
      ...Object.fromEntries(names.map((name) => [name, repository])),
    },
  });
};
