/**
 * Makes long answers easier to read, without a word added, removed or moved: a block of text is cut between two
 * sentences, and its first sentence stands out when its author stressed nothing in it.
 */

/** The part of an HTML tree this needs. */
interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

/** A paragraph is cut at the end of the first sentence past this many characters. */
const AIRY = 220;
/** A longer first sentence is no headline. */
const HEADLINE = 180;
/** The end of a sentence: a word of three letters or more, so that « M. Martin » stays whole, then a capital. */
const END = /(?:[\p{L}\d]{3}|[)\]»”"%]|^)[.!?…]+[)»”"]?\s+(?=[«“"(]?\s?\p{Lu})/gu;

const textOf = (node: Node): string => node.value ?? (node.children ?? []).map(textOf).join('');
const has = (node: Node, tag: string): boolean =>
  node.tagName === tag || (node.children ?? []).some((child) => has(child, tag));

/** Cuts what a paragraph holds at the first end of a sentence that comes after `least` characters. */
function cut(nodes: Node[], least: number): [Node[], Node[]] | undefined {
  let length = 0;
  for (const [index, node] of nodes.entries()) {
    const text = textOf(node);
    // Only between the author's own marks: a sentence in bold or in a link is never cut.
    if (node.type === 'text') {
      for (const end of text.matchAll(END)) {
        const at = end.index + end[0].length;
        if (length + at < least) continue;
        const rest = [{ ...node, value: text.slice(at) }, ...nodes.slice(index + 1)];
        return [[...nodes.slice(0, index), { ...node, value: text.slice(0, at) }], rest];
      }
    }
    length += text.length;
  }
  return undefined;
}

const element = (tagName: string, children: Node[]): Node => ({
  type: 'element',
  tagName,
  properties: {},
  children,
});

function airy(paragraph: Node): Node[] {
  const pieces: Node[][] = [];
  let rest = paragraph.children ?? [];
  for (let halves = cut(rest, AIRY); halves; halves = cut(rest, AIRY)) {
    pieces.push(halves[0]);
    rest = halves[1];
  }
  if (pieces.length === 0) return [paragraph];
  pieces.push(rest);
  const [first = []] = pieces;
  const headline = has(paragraph, 'strong') ? undefined : cut(first, 0);
  const size = headline?.[0].reduce((sum, node) => sum + textOf(node).length, 0) ?? 0;
  if (headline && size <= HEADLINE) pieces[0] = [element('strong', headline[0]), ...headline[1]];
  return pieces.map((children) => element('p', children));
}

/** For react-markdown, on what an agent wrote. */
export function rehypeAiry() {
  return (tree: Node) => {
    tree.children = tree.children?.flatMap((node) => (node.tagName === 'p' ? airy(node) : [node]));
  };
}

/** For react-markdown: a line its author ended ends here too. */
export function rehypeLines() {
  const visit = (node: Node) => {
    if (node.tagName === 'pre' || node.tagName === 'code') return;
    const inText = node.tagName === 'p' || node.tagName === 'li';
    node.children = node.children?.flatMap((child, index, all) => {
      if (child.type !== 'text' || child.value === undefined || !inText) return [child];
      // Between the blocks of a list a line break is only layout, and after a <br> it is already there.
      if (node.tagName === 'li' && !child.value.trim()) return [child];
      const value = all[index - 1]?.tagName === 'br' ? child.value.replace(/^\n/, '') : child.value;
      return value
        .split('\n')
        .flatMap((line, at): Node[] => [
          ...(at > 0 ? [element('br', [])] : []),
          { type: 'text', value: line },
        ]);
    });
    for (const child of node.children ?? []) visit(child);
  };
  return visit;
}
