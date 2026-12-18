interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  data?: { hName: string };
}

const BLOCK_PARENTS = new Set([
  "root",
  "blockquote",
  "listItem",
  "footnoteDefinition",
]);
const LINE_BREAK_TAG = /<br\s*\/?>\n?/i;

const isHtml = (node: MarkdownNode) => node.type === "html";
const isLineBreakTag = (node: MarkdownNode | undefined) =>
  node?.type === "html" && LINE_BREAK_TAG.test(node.value ?? "");
const isBlank = (node: MarkdownNode) =>
  node.type === "text" && !node.value?.trim();

const hasOnlyTags = (nodes: MarkdownNode[]) =>
  nodes.every((node) => isHtml(node) || isBlank(node));

const lineBreak = (): MarkdownNode => ({
  type: "lineBreak",
  data: { hName: "br" },
  children: [],
});

const htmlAsText = (html: MarkdownNode): MarkdownNode[] =>
  (html.value ?? "")
    .split(LINE_BREAK_TAG)
    .flatMap((value, index) => [
      ...(index > 0 ? [lineBreak()] : []),
      ...(value ? [{ type: "text", value }] : []),
    ]);

function readGeneratedText(parent: MarkdownNode): void {
  if (!parent.children) return;
  const holdsBlocks = BLOCK_PARENTS.has(parent.type);
  const onlyTags = hasOnlyTags(parent.children);

  parent.children = parent.children.flatMap((child, index, siblings) => {
    if (child.type === "break") return [lineBreak()];
    if (isHtml(child)) {
      if (holdsBlocks) {
        return [{ type: "paragraph", children: htmlAsText(child) }];
      }
      return onlyTags || isLineBreakTag(child) ? htmlAsText(child) : [child];
    }
    if (child.type === "text" && isLineBreakTag(siblings[index - 1])) {
      return [{ ...child, value: child.value?.replace(/^\n/, "") }];
    }
    readGeneratedText(child);
    return [child];
  });
}

export const remarkGeneratedText = () => readGeneratedText;

export const imageText = (alt: unknown): string =>
  (typeof alt === "string" && alt.trim()) || "Image";
