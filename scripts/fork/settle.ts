#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Runs in the middle of a merge, before anything is built.
// During an upstream merge: node scripts/fork/settle.ts [--dry-run]
// Settles the conflicts where both sides only added lines next to each other, or only changed
// different imports. Where the fork added a line and upstream changed the one beside it, it puts
// both in place and leaves the file open to be read. It never picks one of two versions of a line.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import * as NodeUtil from "node:util";

import type Typescript from "typescript-legacy";

const git = (cwd: string, ...args: ReadonlyArray<string>) =>
  NodeChildProcess.execFileSync("git", args, { cwd, encoding: "utf8" });

/** An update starts in a fresh worktree without packages, so any other checkout's do as well. */
function typescript(): typeof Typescript {
  const here = NodePath.dirname(NodeURL.fileURLToPath(import.meta.url));
  const checkouts = git(here, "worktree", "list", "--porcelain").matchAll(/^worktree (.+)$/gm);
  const others = [...checkouts].map((match) => NodePath.join(match[1]!, "scripts"));
  for (const folder of [here, ...others])
    try {
      return NodeModule.createRequire(NodePath.join(folder, "package.json"))("typescript-legacy");
    } catch {
      // Not installed there.
    }
  throw new Error("The packages are missing. Run `vp install` here, then start settle.ts again.");
}
const ts = typescript();

const BLOCK =
  /^<{7}(?: [^\n]*)?\n([\s\S]*?)^\|{7}(?: [^\n]*)?\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7}(?: [^\n]*)?(?:\n|$)/gm;
const MARKER = /^(?:<{7}|>{7}|={7}|\|{7})(?: |$)/m;
const linesOf = (text: string) => (text === "" ? [] : text.replace(/\n$/, "").split("\n"));
const isTrivial = (line: string) => !/[A-Za-z0-9]/.test(line);

/** What `side` puts before each line of `base` and after the last one, or nothing if it changed one of them. */
function additions(base: ReadonlyArray<string>, side: ReadonlyArray<string>) {
  const gaps: Array<Array<string>> = [[]];
  let next = 0;
  for (const line of side) {
    if (next < base.length && line === base[next]) {
      gaps.push([]);
      next += 1;
    } else gaps.at(-1)!.push(line);
  }
  return next === base.length ? gaps : undefined;
}

function bothAdded(ours: string, base: string, theirs: string): string | undefined {
  const from = linesOf(base);
  const mine = additions(from, linesOf(ours));
  const upstream = additions(from, linesOf(theirs));
  if (!mine || !upstream) return;
  const added = mine.flat();
  // Without a marker nobody can tell whose line it is, and a line on both sides means that upstream
  // now has the fork's change or a version of it.
  if (!added.some((line) => line.includes("fork: "))) return;
  const known = new Set(upstream.flat().map((line) => line.trim()));
  if (added.some((line) => !isTrivial(line) && known.has(line.trim()))) return;
  // An import without a name runs for what it does, so its place matters.
  if ([...added, ...upstream.flat()].some((line) => /^\s*import\s*["']/.test(line))) return;
  // A lone bracket belongs to a block that only one side has in full.
  if ([mine, upstream].some((gaps) => gaps.some((gap) => gap.length > 0 && gap.every(isTrivial))))
    return;
  const out = mine.flatMap((gap, index) => [
    ...gap,
    ...upstream[index]!,
    ...(index < from.length ? [from[index]!] : []),
  ]);
  return out.map((line) => line + "\n").join("");
}

/** The fork only added lines, and upstream changed the ones beside them: upstream's version, with the fork's lines at their old place. */
function addedBeside(ours: string, base: string, theirs: string): string | undefined {
  const from = linesOf(base);
  const now = linesOf(theirs);
  const mine = additions(from, linesOf(ours));
  // Nothing left of upstream's lines means that what the fork's line belonged to may be gone.
  if (!mine || from.length === 0 || now.every(isTrivial)) return;
  const added = mine.flat();
  if (!added.some((line) => line.includes("fork: "))) return;
  const known = new Set(now.map((line) => line.trim()));
  if (added.some((line) => !isTrivial(line) && known.has(line.trim()))) return;
  if (mine.some((gap) => gap.length > 0 && gap.every(isTrivial))) return;
  if ([...added, ...now].some((line) => /^\s*import\s*["']/.test(line))) return;
  const only = (line: string | undefined) => {
    if (line === undefined || isTrivial(line)) return -1;
    const at = now.indexOf(line);
    return at === now.lastIndexOf(line) ? at : -1;
  };
  const places = new Map<number, Array<string>>();
  for (const [index, gap] of mine.entries()) {
    if (gap.length === 0) continue;
    const [above, below] = [only(from[index - 1]), only(from[index])];
    const at =
      above >= 0
        ? above + 1
        : below >= 0
          ? below
          : index === 0
            ? 0
            : index === from.length
              ? now.length
              : -1;
    if (at < 0) return;
    places.set(at, [...(places.get(at) ?? []), ...gap]);
  }
  return [...now, undefined]
    .flatMap((line, index) => [...(places.get(index) ?? []), ...(line === undefined ? [] : [line])])
    .map((line) => line + "\n")
    .join("");
}

/** Whole import statements by module, each with the comments that belong to it. */
function importsOf(text: string) {
  const file = ts.createSourceFile("imports.ts", text, ts.ScriptTarget.Latest, true);
  const found = new Map<string, string>();
  let start = 0;
  for (const node of file.statements) {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
    if (!node.importClause) return;
    const lineEnd = text.indexOf("\n", node.getEnd());
    const end = lineEnd < 0 ? text.length : lineEnd + 1;
    const key = `${node.importClause.isTypeOnly ? "type " : ""}${node.moduleSpecifier.text}`;
    if (found.has(key)) return;
    found.set(key, text.slice(start, end));
    start = end;
  }
  const rest = text.slice(start);
  return rest.trim() === "" ? { found, rest } : undefined;
}

function changedImports(ours: string, base: string, theirs: string): string | undefined {
  const [mine, from, upstream] = [importsOf(ours), importsOf(base), importsOf(theirs)];
  if (!mine || !from || !upstream) return;
  const out = new Map(upstream.found);
  const added: Array<string> = [];
  for (const key of new Set([...from.found.keys(), ...mine.found.keys()])) {
    const [was, own, now] = [from.found.get(key), mine.found.get(key), upstream.found.get(key)];
    if (own === was) continue;
    if (now !== was) return;
    if (own === undefined) out.delete(key);
    else if (was === undefined) added.push(own);
    else out.set(key, own);
  }
  return [...added, ...out.values()].join("") + upstream.rest;
}

function problems(text: string, fileName: string): string | undefined {
  const parsed = ts.transpileModule(text, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ESNext, jsx: ts.JsxEmit.Preserve },
  });
  if (parsed.diagnostics?.length) return "would not parse";
  const names = new Set<string>();
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  for (const node of file.statements.filter(ts.isImportDeclaration)) {
    const clause = node.importClause;
    const bound = clause?.namedBindings;
    for (const name of [
      clause?.name,
      ...(bound === undefined
        ? []
        : ts.isNamespaceImport(bound)
          ? [bound.name]
          : bound.elements.map((element) => element.name)),
    ]) {
      if (!name) continue;
      if (names.has(name.text)) return `would import ${name.text} twice`;
      names.add(name.text);
    }
  }
  return;
}

export interface Settled {
  readonly text: string;
  readonly settled: ReadonlyArray<string>;
  /** Put in place beside a line that upstream changed, so someone has to read it. */
  readonly placed: ReadonlyArray<string>;
  readonly left: number;
}

/** Settles what it safely can in a diff3 file and leaves the other conflicts as they are. */
export function settle(text: string, fileName: string): Settled {
  const all = [...text.matchAll(BLOCK)].length;
  const none = { text, settled: [], placed: [], left: all };
  if (!/\.[cm]?tsx?$/.test(fileName) || all === 0) return none;
  const settled: Array<string> = [];
  const placed: Array<string> = [];
  const result = text.replace(BLOCK, (raw: string, ours: string, base: string, theirs: string) => {
    if (MARKER.test(ours + base + theirs)) return raw;
    const sure = changedImports(ours, base, theirs) ?? bothAdded(ours, base, theirs);
    const candidate = sure ?? addedBeside(ours, base, theirs);
    if (candidate === undefined) return raw;
    (sure === undefined ? placed : settled).push(candidate);
    return candidate;
  });
  const left = all - settled.length - placed.length;
  if (left === all) return none;
  // Upstream's side stands in for what is still open, so the rest can be read as code.
  const readable = result.replace(BLOCK, (_raw, _ours, _base, theirs: string) => theirs);
  if (MARKER.test(readable) || problems(readable, fileName) !== undefined) return none;
  return { text: result, settled, placed, left };
}

/** How many conflicts are still open in a file. */
const openConflicts = (text: string) => (text.match(/^<{7}(?: |$)/gm) ?? []).length;

/** Every conflicted file of the merge under way, with the common version beside both sides. */
function mergedTree(root: string): ReadonlyMap<string, string> {
  const run = NodeChildProcess.spawnSync(
    "git",
    "-c merge.conflictStyle=diff3 merge-tree --write-tree --name-only --no-messages HEAD MERGE_HEAD".split(
      " ",
    ),
    { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 * 64 },
  );
  // 1 means that there are conflicts, everything above that is an error.
  if (run.status !== 0 && run.status !== 1)
    throw new Error(`Is an upstream merge under way? ${run.stderr.trim()}`);
  const [tree, ...paths] = run.stdout.split("\n").filter(Boolean);
  const found = new Map<string, string>();
  for (const path of paths) {
    const file = NodeChildProcess.spawnSync("git", ["show", `${tree}:${path}`], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 64,
    });
    if (file.status === 0) found.set(path, file.stdout);
  }
  return found;
}

function main(dryRun: boolean) {
  const root = git(process.cwd(), "rev-parse", "--show-toplevel").trim();
  const paths = git(root, "diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
  const merged = mergedTree(root);
  let open = 0;
  for (const path of paths) {
    const here = NodePath.join(root, path);
    const text = merged.get(path);
    // A file only one side still has, or one that rerere or a person has worked on already.
    const untouched =
      text !== undefined &&
      NodeFS.existsSync(here) &&
      openConflicts(NodeFS.readFileSync(here, "utf8")) === openConflicts(text);
    const result = untouched ? settle(text, path) : undefined;
    if (!result || result.text === text) {
      open += 1;
      console.log(`OPEN     ${path}`);
      continue;
    }
    const { settled, placed, left } = result;
    const done = left === 0 && placed.length === 0;
    if (!done) open += 1;
    if (!dryRun) {
      NodeFS.writeFileSync(here, result.text);
      if (done) git(root, "add", "--", path);
    }
    const state = done ? "SETTLED" : left === 0 ? "READ   " : "PARTLY ";
    console.log(
      `${state}  ${path}: ${settled.length} settled, ${placed.length} to read, ${left} left`,
    );
    const show = (parts: ReadonlyArray<string>, mark: string) => {
      for (const part of parts) console.log(part.replace(/^/gm, `  ${mark} `).trimEnd());
    };
    show(settled, " ");
    show(placed, "?");
  }
  console.log(
    `${paths.length - open} of ${paths.length} files settled and staged. READ: upstream changed the line beside ours, so check that ours still fits, then stage the file. In every file, also read what else upstream changed and see whether the fork's rule belongs there too.`,
  );
}

if (import.meta.main) {
  const { values } = NodeUtil.parseArgs({ options: { "dry-run": { type: "boolean" } } });
  main(values["dry-run"] === true);
}
