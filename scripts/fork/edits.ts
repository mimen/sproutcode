// oxlint-disable effecttsgo/node-builtin-import -- The release check runs this before anything is built.
// The fork's edits inside upstream's files, and which of them an upstream merge dropped.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";

import ts from "typescript-legacy";

export interface Edit {
  /** Stable while the edit's own lines stay the same. */
  readonly id: string;
  readonly path: string;
  readonly line: number;
  /** Upstream's line that `removed` starts at, or that `added` stands in front of. */
  readonly from: number;
  readonly added: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
}

export interface LostEdit {
  readonly edit: Edit;
  /** The fork lines that are gone, or upstream's old lines that came back. */
  readonly lost: ReadonlyArray<string>;
  readonly reason: "gone" | "file-gone" | "old-lines-back" | "displaced" | "twice" | "changed";
}

/** Written by a generator that has its own check, so a merge rebuilds them. */
const GENERATED = [/\.gen\.ts$/, /\/agentContextBudget\.json$/, /(^|\/)pnpm-lock\.yaml$/];
export const isGenerated = (path: string) => GENERATED.some((pattern) => pattern.test(path));

export function git(cwd: string, ...args: ReadonlyArray<string>): string {
  return NodeChildProcess.execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const lines = (text: string) => text.split("\n").filter((line) => line !== "");

/** Contents of many files at one commit, in one git process. A missing file is absent. */
export function readFiles(cwd: string, ref: string, paths: Iterable<string>): Map<string, string> {
  const wanted = [...new Set(paths)];
  const found = new Map<string, string>();
  if (wanted.length === 0) return found;
  const out = NodeChildProcess.execFileSync("git", ["cat-file", "--batch"], {
    cwd,
    input: wanted.map((path) => `${ref}:${path}\n`).join(""),
    maxBuffer: 1024 * 1024 * 1024,
  });
  let at = 0;
  for (const path of wanted) {
    const end = out.indexOf(10, at);
    const header = out.toString("utf8", at, end);
    at = end + 1;
    if (header.endsWith(" missing")) continue;
    const size = Number(header.split(" ").at(-1));
    found.set(path, out.toString("utf8", at, at + size));
    at += size + 1;
  }
  return found;
}

const editId = (path: string, added: ReadonlyArray<string>, removed: ReadonlyArray<string>) =>
  NodeCrypto.createHash("sha256")
    .update([path, ...added, "\0", ...removed].map((line) => line.trim()).join("\n"))
    .digest("hex")
    .slice(0, 10);

/** The fork's edits in files upstream also has: `upstream` against `fork`. */
export function forkEdits(
  cwd: string,
  upstream: string,
  fork: string,
  options: ReadonlyArray<string> = ["--no-renames", "--diff-filter=M"],
  paths: ReadonlyArray<string> = [],
): ReadonlyArray<Edit> {
  const diff = git(
    cwd,
    "diff",
    "-U0",
    "--no-color",
    "--no-ext-diff",
    ...options,
    upstream,
    fork,
    "--",
    ...paths,
  );
  const edits: Array<Edit> = [];
  let path = "";
  let hunk:
    | { line: number; from: number; added: Array<string>; removed: Array<string> }
    | undefined;
  const flush = () => {
    if (hunk === undefined) return;
    edits.push({ id: editId(path, hunk.added, hunk.removed), path, ...hunk });
    hunk = undefined;
  };
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) {
      flush();
      path = "";
    } else if (path === "" && line.startsWith("+++ b/")) {
      path = line.slice(6).replace(/\t$/, "");
    } else if (line.startsWith("@@ ")) {
      flush();
      const [, from, count] = /^@@ -(\d+)(?:,(\d+))?/.exec(line)!;
      hunk = {
        line: Number(/\+(\d+)/.exec(line)?.[1] ?? 0),
        // Git names the line above an insertion.
        from: Number(from) + (count === "0" ? 1 : 0),
        added: [],
        removed: [],
      };
    } else if (hunk !== undefined && line.startsWith("+")) {
      hunk.added.push(line.slice(1));
    } else if (hunk !== undefined && line.startsWith("-")) {
      hunk.removed.push(line.slice(1));
    }
  }
  flush();
  return edits;
}

type Counts = Map<string, number>;
const bump = (counts: Counts, key: string) => counts.set(key, (counts.get(key) ?? 0) + 1);

const COMMENT_LINE = /^(\/\/|\/\*|\*|\{\/\*|<!--|#(?!!))/;
/** A line as compared: without indentation, and without the `// fork: <feature>` mark at its end. */
const plain = (line: string) => line.replace(/\s*\/\/ ?fork:.*$/, "").trim();
/** Lines whose loss changes nothing: blank, only punctuation, or only a comment. */
export const isSignificant = (line: string) =>
  /\w/.test(plain(line)) && !COMMENT_LINE.test(line.trim());

const lineCounts = (source: string): Counts => {
  const counts: Counts = new Map();
  for (const line of source.split("\n")) bump(counts, plain(line));
  return counts;
};

const isScript = (path: string) => /\.[cm]?[jt]sx?$/.test(path);
const isTest = (path: string) => /\.(test|story|e2e)\.[jt]sx?$|\/testkit\//.test(path);

interface Token {
  /** An implied one isn't written there: what an operator takes as one value, or `x: x` for `{ x }`. */
  readonly kind: "word" | "implied" | "other";
  readonly text: string;
  /** Where a name is used that may be a local one. */
  readonly name?: ts.Node;
}

interface Script {
  /** Every word in code, and how often. Comments don't count. */
  readonly words: Counts;
  /** Names declared here and not exported, which a tidy-up may rename. */
  readonly locals: ReadonlySet<string>;
  /** The code as tokens with those names blanked, so renames and reformatting read the same. */
  readonly shape: (blanked: ReadonlySet<string>) => string;
  readonly tokensByLine: ReadonlyMap<number, ReadonlyArray<Token>>;
}

const SEPARATOR = "\u0001";
const BLANK = "$";
const isWritten = (token: Token) => token.kind !== "implied";
const GROUP = ["\u27e8", "\u27e9"] as const;

/** `a && (b || c)`: what an operator takes as one value, whether or not it needs parentheses. */
const isGroup = (node: ts.Node): boolean => {
  if (!ts.isBinaryExpression(node) && !ts.isConditionalExpression(node)) return false;
  let parent = node.parent;
  while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
  if (ts.isBinaryExpression(parent))
    return !ts.isBinaryExpression(node) || parent.operatorToken.kind !== node.operatorToken.kind;
  return ts.isConditionalExpression(parent) || ts.isPrefixUnaryExpression(parent);
};

/** Trailing commas and wrapping parentheses come and go with the formatter. */
const isFormatting = (token: Token) => /^[,()]$/.test(token.text);

const shapeOf = (tokens: ReadonlyArray<Token>, blanked: ReadonlySet<string>) =>
  SEPARATOR +
  tokens
    .filter((token) => !isFormatting(token))
    .map((token) => (token.kind === "word" && blanked.has(token.text) ? BLANK : token.text))
    .join(SEPARATOR) +
  SEPARATOR;

const isScope = (node: ts.Node) =>
  ts.isFunctionLike(node) ||
  ts.isSourceFile(node) ||
  ts.isBlock(node) ||
  ts.isCaseBlock(node) ||
  ts.isCatchClause(node) ||
  ts.isForStatement(node) ||
  ts.isForOfStatement(node) ||
  ts.isForInStatement(node);

const declared = new WeakMap<ts.Node, ReadonlySet<string>>();
/** The names a scope declares itself, not the ones inside its inner scopes. */
function declaredIn(scope: ts.Node): ReadonlySet<string> {
  const known = declared.get(scope);
  if (known !== undefined) return known;
  const names = new Set<string>();
  const look = (node: ts.Node) => {
    const name = ts.isImportClause(node) ? node.name : (node as Partial<ts.NamedDeclaration>).name;
    if (
      name !== undefined &&
      ts.isIdentifier(name) &&
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isBindingElement(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isImportClause(node) ||
        ts.isImportSpecifier(node) ||
        ts.isNamespaceImport(node))
    )
      names.add(name.text);
    if (!isScope(node)) ts.forEachChild(node, look);
  };
  ts.forEachChild(scope, look);
  declared.set(scope, names);
  return names;
}

function isKnownAt(place: ts.Node, name: string): boolean {
  for (let at = place; at !== undefined; at = at.parent)
    if (isScope(at) && declaredIn(at).has(name)) return true;
  return false;
}

/**
 * Whether two pieces of code are the same but for formatting and renamed local names. It's a rename
 * when neither side knows the other's name there. Where both names are known, they are two values.
 */
function isSameCode(was: ReadonlyArray<Token>, now: ReadonlyArray<Token>): boolean {
  const oldNames = new Map<string, string>();
  return (
    was.length === now.length &&
    was.every((old, index) => {
      const current = now[index]!;
      if (old.text === current.text) return true;
      if (old.name === undefined || current.name === undefined) return false;
      const oldName = oldNames.get(current.text) ?? old.text;
      oldNames.set(current.text, oldName);
      return (
        oldName === old.text &&
        isKnownAt(old.name, old.text) &&
        isKnownAt(current.name, current.text) &&
        !isKnownAt(old.name, current.text) &&
        !isKnownAt(current.name, old.text)
      );
    })
  );
}

/** Not the `x` of `a.x`, `{ x: 1 }`, `{ x: own } = a` or `<A x="1" />`, which belongs to something else. */
const isOwnName = (node: ts.Node) => {
  const { parent } = node;
  return (
    ts.isIdentifier(node) &&
    !(
      (ts.isPropertyAccessExpression(parent) ||
        ts.isPropertyAssignment(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isJsxAttribute(parent)) &&
      parent.name === node
    ) &&
    !(ts.isBindingElement(parent) && parent.propertyName === node)
  );
};

/** `{ x }` means `{ x: x }`, and only the second `x` changes in a rename. */
const isShorthand = (node: ts.Node) =>
  ts.isShorthandPropertyAssignment(node.parent)
    ? node.parent.name === node
    : ts.isBindingElement(node.parent) &&
      ts.isObjectBindingPattern(node.parent.parent) &&
      node.parent.name === node &&
      node.parent.propertyName === undefined &&
      node.parent.dotDotDotToken === undefined;

function script(path: string, source: string): Script {
  const file = ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const locals = new Set<string>();
  const addName = (name: ts.BindingName) => {
    if (ts.isIdentifier(name)) {
      locals.add(name.text);
      return;
    }
    for (const element of name.elements) {
      // `{ given: own }` declares `own`. `{ given }` still names someone else's property.
      if (
        ts.isBindingElement(element) &&
        (element.propertyName !== undefined || ts.isArrayBindingPattern(name))
      )
        addName(element.name);
    }
  };
  const words: Counts = new Map();
  const tokens: Array<Token> = [];
  const tokensByLine = new Map<number, Array<Token>>();
  const add = (token: Token, position: number) => {
    tokens.push(token);
    const line = file.getLineAndCharacterOfPosition(position).line + 1;
    const known = tokensByLine.get(line);
    if (known === undefined) tokensByLine.set(line, [token]);
    else known.push(token);
  };
  const visit = (node: ts.Node, exported: boolean) => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && !exported) addName(node.name);
    const children = node.getChildren(file);
    if (children.length > 0) {
      const group = isGroup(node);
      if (group) add({ kind: "implied", text: GROUP[0] }, node.getStart(file));
      const inExport =
        ts.isVariableStatement(node) &&
        node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
      const passOn = ts.isVariableDeclarationList(node) || node.kind === ts.SyntaxKind.SyntaxList;
      for (const child of children) visit(child, inExport || (exported && passOn));
      if (group) add({ kind: "implied", text: GROUP[1] }, node.getEnd());
      return;
    }
    const raw = node.getText(file);
    if (raw === "") return;
    const isText = ts.isStringLiteralLike(node) || ts.isJsxText(node);
    const token: Token = isText
      ? { kind: "word", text: node.text.trim() }
      : {
          kind: /^[A-Za-z_$][\w$]*$/.test(raw) ? "word" : "other",
          text: raw,
          ...(isOwnName(node) ? { name: node } : {}),
        };
    if (token.text === "") return;
    if (token.kind === "word") bump(words, token.text);
    if (isShorthand(node))
      for (const text of [raw, ":"]) add({ kind: "implied", text }, node.getStart(file));
    add(token, node.getStart(file));
  };
  visit(file, false);
  return {
    words,
    locals,
    shape: lastOnly((blanked: ReadonlySet<string>) => shapeOf(tokens.filter(isWritten), blanked)),
    tokensByLine,
  };
}

/** Remembers one answer. Edits come file by file, and everything about every file doesn't fit in memory. */
function lastOnly<K, A>(make: (key: K) => A): (key: K) => A {
  let last: { readonly key: K; readonly made: A } | undefined;
  return (key) => {
    if (last?.key !== key) last = { key, made: make(key) };
    return last.made;
  };
}

function occurrences(haystack: string, needle: string): number {
  let count = 0;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1))
    count += 1;
  return count;
}

interface Version {
  /** The file's lines, the first one at 0. */
  readonly rows: ReadonlyArray<string>;
  readonly lines: Counts;
  readonly script: Script | undefined;
}

/** Parsed only when asked: most lines are found as written. */
function version(path: string, source: string | undefined): Version {
  let parsed: Script | undefined;
  return {
    rows: source?.split("\n") ?? [],
    lines: source === undefined ? new Map() : lineCounts(source),
    get script() {
      if (source === undefined || !isScript(path)) return undefined;
      parsed ??= script(path, source);
      return parsed;
    },
  };
}

interface Sides<A> {
  /** Upstream's file the fork's edit was written against, and the newer one it has to survive. */
  readonly oldUpstream: A;
  readonly newUpstream: A;
  readonly before: A;
  readonly after: A;
}
interface Versions extends Sides<Version> {
  /**
   * Local names a rename can explain. In a merge those are the ones only the fork before or only the
   * result declares. A change on purpose may exchange any of them.
   */
  readonly renamed: ReadonlySet<string>;
}

/** How many there should be now: the fork's own, on top of however many upstream has today. */
const expected = <A>(count: (version: A) => number, at: Sides<A>) =>
  count(at.before) - count(at.oldUpstream) + count(at.newUpstream);

const survives = (count: (version: Version) => number, at: Versions) =>
  count(at.after) >= Math.max(1, expected(count, at));

interface ForkLine {
  readonly text: string;
  readonly number: number;
}

const forkLines = (edit: Edit): ReadonlyArray<ForkLine> =>
  edit.added
    .map((text, index) => ({ text, number: edit.line + index }))
    .filter((line) => isSignificant(line.text));

const tokensOf = (line: ForkLine, at: Versions) =>
  at.before.script?.tokensByLine.get(line.number)?.filter(isWritten) ?? [];

/** Words on a line that upstream's file never had, other than names local to the file. */
function forkWords(line: ForkLine, at: Versions): ReadonlyArray<string> {
  const { before, oldUpstream } = at;
  const own = tokensOf(line, at)
    .filter((token) => token.kind === "word" && token.text.length > 1)
    .map((token) => token.text)
    .filter((word) => !oldUpstream.script?.words.has(word) && !before.script!.locals.has(word));
  return [...new Set(own)];
}

/** Whether one fork line is still there, as written or tidied up. */
function lineSurvives(line: ForkLine, at: Versions): boolean {
  const text = plain(line.text);
  if (survives((version) => version.lines.get(text) ?? 0, at)) return true;
  if (at.after.script === undefined || at.before.script === undefined) return false;
  const wordCount = (word: string) => (version: Version) => version.script?.words.get(word) ?? 0;
  const words = forkWords(line, at);
  if (words.length > 0) return words.every((word) => survives(wordCount(word), at));
  const tokens = tokensOf(line, at);
  // A later line of a multi-line string has no token of its own, so only its text can match.
  if (tokens.length === 0) return false;
  if (!tokens.some((token) => token.kind === "word")) return true;
  const shape = shapeOf(tokens, at.renamed);
  return survives(
    (v) => (v.script === undefined ? 0 : occurrences(v.script.shape(at.renamed), shape)),
    at,
  );
}

/** Lines the fork took out that are back, other than ones upstream added itself. */
const returned = (edit: Edit, at: Versions) =>
  edit.removed.filter((line) => {
    const text = plain(line);
    if (!isSignificant(line) || text.length < 12) return false;
    const count = (version: Version) => version.lines.get(text) ?? 0;
    const upstreamAdded = Math.max(0, count(at.newUpstream) - count(at.oldUpstream));
    return count(at.after) > count(at.before) + upstreamAdded;
  });

/** Upstream lines around an edit that say where it belongs. The second is for one git drew elsewhere. */
const MARGINS = [1, 4];

/** Where lines `[from, to)` of the old side went, given that no change crosses an end of them. */
function carried(changes: ReadonlyArray<Edit>, from: number, to: number) {
  const growth = (some: ReadonlyArray<Edit>) =>
    some.reduce((sum, { added, removed }) => sum + added.length - removed.length, 0);
  return {
    start: from + growth(changes.filter((change) => change.from + change.removed.length <= from)),
    end: to + growth(changes.filter((change) => change.from < to)),
  };
}

/**
 * Whether an edit still stands where it belongs and reads the same, and what is wrong if not. Only
 * known where upstream left the lines around it alone: then the edit has to come through as it was,
 * and anything else is a mistake in the merge.
 */
function outOfPlace(
  edit: Edit,
  at: Versions,
  changes: {
    /** From upstream's old file to the fork's, to upstream's new one, and from that to the result. */
    readonly fork: ReadonlyArray<Edit>;
    readonly upstream: ReadonlyArray<Edit>;
    readonly result: ReadonlyArray<Edit>;
  },
): Pick<LostEdit, "reason" | "lost"> | "same" | undefined {
  const own = forkLines(edit);
  if (own.length > 0 && own.every((line) => /^\s*(import |export (type )?[{*])/.test(line.text)))
    return undefined;
  type Range = ReturnType<typeof carried>;
  const text = ({ rows }: Version, { start, end }: Range) =>
    rows
      .slice(start - 1, end - 1)
      .map(plain)
      .filter((line) => line !== "");
  const code = ({ tokensByLine }: Script, { start, end }: Range) =>
    Array.from({ length: end - start }, (_, line) => tokensByLine.get(start + line) ?? [])
      .flat()
      .filter((token) => !isFormatting(token));
  const isSame = (was: Range, now: Range) =>
    at.before.script === undefined || at.after.script === undefined
      ? text(at.before, was).join("\n") === text(at.after, now).join("\n")
      : isSameCode(code(at.before.script, was), code(at.after.script, now));
  let here: ReadonlyArray<string> | undefined;
  for (const margin of MARGINS) {
    let from = Math.max(1, edit.from - margin);
    let to = Math.min(at.oldUpstream.rows.length + 1, edit.from + edit.removed.length + margin);
    for (;;) {
      const theirs = changes.upstream.some(
        (change) => change.from <= to && change.from + change.removed.length >= from,
      );
      if (theirs) break;
      const shift = carried(changes.upstream, from, to).start - from;
      const crossing = (change: Edit, by: number) => {
        const [start, end] = [change.from - by, change.from - by + change.removed.length];
        return start < to && end > from && (start < from || end > to) ? { start, end } : undefined;
      };
      const wider =
        changes.fork.map((change) => crossing(change, 0)).find(Boolean) ??
        changes.result.map((change) => crossing(change, shift)).find(Boolean);
      if (wider !== undefined) {
        [from, to] = [Math.min(from, wider.start), Math.max(to, wider.end)];
        continue;
      }
      const now = carried(changes.result, from + shift, to + shift);
      if (isSame(carried(changes.fork, from, to), now)) return "same";
      here ??= text(at.after, now);
      break;
    }
  }
  if (here === undefined) return undefined;
  const spot = here;
  const missing = own.filter((line) => !spot.includes(plain(line.text)));
  const times = (lines: ReadonlyArray<string>, text: string) =>
    lines.filter((line) => plain(line) === text).length;
  const twice = own.filter(({ text }) => times(spot, plain(text)) > times(edit.added, plain(text)));
  const [reason, lost] = missing.some((line) => at.after.lines.has(plain(line.text)))
    ? (["displaced", missing] as const)
    : missing.length === 0 && twice.length > 0
      ? (["twice", twice] as const)
      : (["changed", missing.length > 0 ? missing : own] as const);
  return {
    reason,
    lost: lost.length > 0 ? lost.map((line) => line.text) : edit.removed,
  };
}

/** How many files are read in one go. */
const BATCH = 300;

export interface Merge {
  /** The fork before the merge, and the result. */
  readonly before: string;
  readonly after: string;
  /** The upstream commit each of them contains. */
  readonly oldUpstream: string;
  readonly newUpstream: string;
}

/**
 * Every fork edit in `before` that `after` no longer has. With `inPlace` also the ones that are
 * there but not where they were, which is right for a merge and too strict for a change on purpose.
 */
export function lostEdits(
  cwd: string,
  merge: Merge,
  options: { readonly inPlace?: boolean } = {},
): ReadonlyArray<LostEdit> {
  const edits = forkEdits(cwd, merge.oldUpstream, merge.before).filter(
    (edit) => !isGenerated(edit.path),
  );
  const paths = new Set(edits.map((edit) => edit.path));
  const renamed = new Map<string, string>();
  for (const row of lines(
    git(
      cwd,
      "diff",
      "-M",
      "--name-status",
      "--diff-filter=R",
      merge.oldUpstream,
      merge.newUpstream,
    ),
  )) {
    const [, from, to] = row.split("\t");
    if (from !== undefined && to !== undefined && paths.has(from)) renamed.set(from, to);
  }
  const nowAt = (path: string) => renamed.get(path) ?? path;

  const batchOf = new Map([...paths].map((path, index) => [path, Math.floor(index / BATCH)]));
  const batch = lastOnly((index: number): Sides<ReadonlyMap<string, string>> => {
    const some = [...paths].slice(index * BATCH, (index + 1) * BATCH);
    return {
      oldUpstream: readFiles(cwd, merge.oldUpstream, some),
      before: readFiles(cwd, merge.before, some),
      newUpstream: readFiles(cwd, merge.newUpstream, some.map(nowAt)),
      after: readFiles(cwd, merge.after, some.map(nowAt)),
    };
  });
  const textOf = (path: string): Sides<string | undefined> => {
    const { oldUpstream, before, newUpstream, after } = batch(batchOf.get(path)!);
    return {
      oldUpstream: oldUpstream.get(path),
      before: before.get(path),
      newUpstream: newUpstream.get(nowAt(path)),
      after: after.get(nowAt(path)),
    };
  };
  const versions = lastOnly((path: string): Versions => {
    const text = textOf(path);
    const before = version(path, text.before);
    const after = version(nowAt(path), text.after);
    let renamed: ReadonlySet<string> | undefined;
    return {
      oldUpstream: version(path, text.oldUpstream),
      before,
      newUpstream: version(nowAt(path), text.newUpstream),
      after,
      get renamed() {
        const [was, now] = [before, after].map(({ script }) => new Set(script?.locals));
        renamed ??= options.inPlace ? was!.symmetricDifference(now!) : was!.union(now!);
        return renamed;
      },
    };
  });

  const byPath = (some: ReadonlyArray<Edit>) => Map.groupBy(some, (edit) => edit.path);
  const forkChanges = byPath(edits);
  const newPaths = [...paths].map(nowAt);
  const changesFrom = (from: string, to: string, ...how: ReadonlyArray<string>) =>
    options.inPlace && paths.size > 0
      ? byPath(forkEdits(cwd, from, to, how, [...new Set([...paths, ...newPaths])]))
      : new Map<string, ReadonlyArray<Edit>>();
  const upstreamChanges = changesFrom(
    merge.oldUpstream,
    merge.newUpstream,
    "-M",
    "--diff-filter=MR",
  );
  const resultChanges = changesFrom(
    merge.newUpstream,
    merge.after,
    "--no-renames",
    "--diff-filter=M",
  );
  const misplaced = (edit: Edit, at: Versions) => {
    if (!options.inPlace || isTest(edit.path)) return undefined;
    const text = textOf(edit.path);
    // An untouched file has every edit where it was.
    if (!text.before || !text.newUpstream || !text.after || text.before === text.after)
      return undefined;
    return outOfPlace(edit, at, {
      fork: forkChanges.get(edit.path)!,
      upstream: upstreamChanges.get(nowAt(edit.path)) ?? [],
      result: resultChanges.get(nowAt(edit.path)) ?? [],
    });
  };

  const suspects: Array<LostEdit> = [];
  for (const edit of edits) {
    const at = versions(edit.path);
    const place = misplaced(edit, at);
    const gone = place === "same" ? [] : forkLines(edit).filter((line) => !lineSurvives(line, at));
    if (gone.length > 0) {
      suspects.push({
        edit,
        lost: gone.map((line) => line.text),
        reason: textOf(edit.path).after === undefined ? "file-gone" : "gone",
      });
      continue;
    }
    const back = returned(edit, at);
    if (back.length > 0) {
      suspects.push({ edit, lost: back, reason: "old-lines-back" });
      continue;
    }
    if (place !== undefined && place !== "same") suspects.push({ edit, ...place });
  }
  if (suspects.length === 0) return [];
  // A move changes its destination and leaves a difference from the new upstream file.
  const changed = new Set(
    lines(git(cwd, "diff", "--name-only", "--no-renames", merge.before, merge.after)),
  );
  const destinations = lines(
    git(
      cwd,
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=M",
      merge.newUpstream,
      merge.after,
    ),
  ).filter((path) => changed.has(path) && isScript(path) && !isTest(path));
  const sources = readFiles(cwd, merge.after, destinations);
  /** Many edits ask about the same few files, so what they compare is kept, and only that. */
  const elsewhere = new Map<string, Sides<string>>();
  const shapesOf = (path: string): Sides<string> => {
    const known = elsewhere.get(path);
    if (known !== undefined) return known;
    const read = (ref: string) => {
      const there = version(path, readFiles(cwd, ref, [path]).get(path)).script;
      return there?.shape(there.locals) ?? "";
    };
    const made: Sides<string> = {
      oldUpstream: read(merge.oldUpstream),
      before: read(merge.before),
      newUpstream: read(merge.newUpstream),
      after: read(merge.after),
    };
    elsewhere.set(path, made);
    return made;
  };
  /** Upstream often splits a file, and the edit follows its code into another one. */
  const moved = ({ edit, reason }: LostEdit): boolean => {
    if (reason !== "gone" && reason !== "file-gone") return false;
    const here = versions(edit.path);
    return forkLines(edit)
      .filter((line) => !lineSurvives(line, here))
      .every((line) => {
        const words = forkWords(line, here);
        // Without a word of the fork's own, a line could match anywhere and proves no move.
        if (words.length === 0) return false;
        const shape = shapeOf(tokensOf(line, here), here.before.script!.locals);
        return destinations.some((path) => {
          if (
            path === nowAt(edit.path) ||
            !words.every((word) => sources.get(path)?.includes(word))
          )
            return false;
          const there = shapesOf(path);
          const count = (code: string) => occurrences(code, shape);
          return count(there.after) > Math.max(count(there.before), expected(count, there));
        });
      });
  };
  return suspects.filter((suspect) => !moved(suspect));
}

/**
 * What commit messages say was dropped on purpose, by edit or by file:
 * `Fork-Dropped: <edit id or path> <why>`.
 */
export function explained(cwd: string, before: string, after: string): ReadonlyMap<string, string> {
  const messages = git(cwd, "log", "--format=%B", `${before}..${after}`);
  return new Map(
    [...messages.matchAll(/^Fork-Dropped: (\S+) (\S.{9,})$/gm)].map((match) => [
      match[1]!,
      match[2]!,
    ]),
  );
}

export const isExplained = (reasons: ReadonlyMap<string, string>, edit: Edit) =>
  reasons.has(edit.id) || reasons.has(edit.path);
