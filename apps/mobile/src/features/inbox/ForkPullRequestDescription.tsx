import type { Nodes, Root } from "mdast";
import { useMemo } from "react";
import { View } from "react-native";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

import { PullRequestMarkdown } from "../pull-requests/PullRequestMarkdown";

type Part =
  | { readonly start: number; readonly text: string }
  | { readonly start: number; readonly rows: ReadonlyArray<ReadonlyArray<string>> };

const parser = unified().use(remarkParse).use(remarkGfm);
/** More columns than this leave a phone too little room for each picture. */
const MAX_COLUMNS = 3;

const some = (node: Nodes, type: Nodes["type"]): boolean =>
  node.type === type || ("children" in node && node.children.some((child) => some(child, type)));

/**
 * The body, with each table of pictures taken apart. The native table gives a picture a column of
 * its own width and scrolls sideways, which hides After behind Before.
 */
function descriptionParts(body: string): ReadonlyArray<Part> {
  const root: Root = parser.parse(body);
  // A piece on its own would lose the references defined elsewhere in the body.
  if (some(root, "definition") || some(root, "footnoteDefinition"))
    return [{ start: 0, text: body }];
  const source = (node: Nodes) =>
    body.slice(node.position!.start.offset, node.position!.end.offset);
  const parts: Part[] = [];
  let end = 0;
  const addText = (until: number) => {
    const text = body.slice(end, until);
    if (text.trim()) parts.push({ start: end, text });
  };
  for (const node of root.children) {
    if (node.type !== "table" || !some(node, "image")) continue;
    if (node.children.some((row) => row.children.length > MAX_COLUMNS)) continue;
    const start = node.position!.start.offset!;
    addText(start);
    const rows = node.children.map((row, index) =>
      row.children.map((cell) => {
        const text = cell.children.map(source).join("");
        return index === 0 && text ? `**${text}**` : text;
      }),
    );
    parts.push({ start, rows });
    end = node.position!.end.offset!;
  }
  addText(body.length);
  return parts;
}

/** A pull request's description in a card, with Before and After side by side as GitHub has them. */
export function ForkPullRequestDescription({ body }: { readonly body: string }) {
  const parts = useMemo(() => descriptionParts(body), [body]);
  return (
    <View className="gap-3">
      {parts.map((part) =>
        "text" in part ? (
          <PullRequestMarkdown key={part.start} markdown={part.text} imageGroupMarkdown={body} />
        ) : (
          <View key={part.start} className="gap-2">
            {part.rows.map((cells, row) => (
              // oxlint-disable-next-line react/no-array-index-key -- rows have no identity besides position
              <View key={row} className="flex-row gap-3">
                {cells.map((cell, column) => (
                  // oxlint-disable-next-line react/no-array-index-key -- cells have no identity besides position
                  <View key={column} className="min-w-0 flex-1">
                    <PullRequestMarkdown markdown={cell} imageGroupMarkdown={body} />
                  </View>
                ))}
              </View>
            ))}
          </View>
        ),
      )}
    </View>
  );
}
