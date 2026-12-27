#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- Runs in the middle of a merge, before anything is built.
// During an upstream merge: node scripts/fork/settle.ts [--dry-run]
// Settles the conflicts where both sides only added lines next to each other, or only changed
// different imports. It never decides between two versions of the same line.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import ts from "typescript-legacy";

import { git } from "./edits.ts";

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
  readonly left: number;
}

/** Settles what it safely can in a diff3 file and leaves the other conflicts as they are. */
export function settle(text: string, fileName: string): Settled {
  const all = [...text.matchAll(BLOCK)].length;
  const none = { text, settled: [], left: all };
  if (!/\.[cm]?tsx?$/.test(fileName) || all === 0) return none;
  const settled: Array<string> = [];
  const result = text.replace(BLOCK, (raw: string, ours: string, base: string, theirs: string) => {
    if (MARKER.test(ours + base + theirs)) return raw;
    const candidate = changedImports(ours, base, theirs) ?? bothAdded(ours, base, theirs);
    if (candidate === undefined) return raw;
    settled.push(candidate);
    return candidate;
  });
  const left = all - settled.length;
  if (settled.length === 0) return none;
  // Upstream's side stands in for what is still open, so the rest can be read as code.
  const readable = result.replace(BLOCK, (_raw, _ours, _base, theirs: string) => theirs);
  if (MARKER.test(readable) || problems(readable, fileName) !== undefined) return none;
  return { text: result, settled, left };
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
    if (!result || result.settled.length === 0) {
      open += 1;
      console.log(`OPEN     ${path}`);
      continue;
    }
    if (!dryRun) {
      NodeFS.writeFileSync(here, result.text);
      if (result.left === 0) git(root, "add", "--", path);
    }
    if (result.left > 0) open += 1;
    console.log(
      result.left === 0
        ? `SETTLED  ${path}`
        : `PARTLY   ${path}: ${result.settled.length} settled, ${result.left} left`,
    );
    for (const part of result.settled) console.log(part.replace(/^/gm, "    ").trimEnd());
  }
  console.log(
    `${paths.length - open} of ${paths.length} files settled. Only the conflicts are: in each of these files, read what else upstream changed and see whether the fork's rule belongs there too.`,
  );
}

if (import.meta.main) {
  const { values } = NodeUtil.parseArgs({ options: { "dry-run": { type: "boolean" } } });
  main(values["dry-run"] === true);
}
