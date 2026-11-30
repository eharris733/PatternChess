/**
 * The review's analysis board: the game as a main line plus the variations
 * the player plays from any position. Pure and immutable (each change returns
 * a new tree) so React can hold it in state; the iOS port is
 * ios/PatternChess/Core/Review/MoveTree.swift (tests copied from
 * moveTree.test.ts). The caller works out SAN and FEN (chess.js / ChessKit).
 *
 * A node is a position; its `children[0]` is the continuation shown as the
 * line, later children are side lines that branch there.
 */

export interface TreeNode {
  id: string;
  parent: string | null;
  fen: string;
  /** The move that led here (null at the root). */
  uci: string | null;
  san: string | null;
  /** Moves from the root. */
  ply: number;
  /** On the game's own moves. */
  main: boolean;
  children: string[];
}

export interface MoveTree {
  nodes: Record<string, TreeNode>;
  root: string;
  /** Next variation id. */
  seq: number;
}

export interface TreeMove {
  uci: string;
  san: string;
  fen: string;
}

export const ROOT_ID = 'root';

/** The game's position after `ply` moves (0 = the start). */
export function mainNodeId(ply: number): string {
  return ply === 0 ? ROOT_ID : `m${ply}`;
}

/** A tree holding the game's moves as its main line. */
export function createTree(startFen: string, moves: readonly TreeMove[]): MoveTree {
  const nodes: Record<string, TreeNode> = {
    [ROOT_ID]: { id: ROOT_ID, parent: null, fen: startFen, uci: null, san: null, ply: 0, main: true, children: [] },
  };
  let parent = ROOT_ID;
  moves.forEach((m, i) => {
    const id = mainNodeId(i + 1);
    nodes[id] = { id, parent, fen: m.fen, uci: m.uci, san: m.san, ply: i + 1, main: true, children: [] };
    nodes[parent].children.push(id);
    parent = id;
  });
  return { nodes, root: ROOT_ID, seq: 1 };
}

/**
 * Plays `move` from `parentId`. An existing child with the same move is
 * reused (no duplicate lines); otherwise a new side line starts there.
 */
export function addMove(tree: MoveTree, parentId: string, move: TreeMove): { tree: MoveTree; id: string } {
  const parent = tree.nodes[parentId];
  if (!parent) return { tree, id: parentId };
  const existing = parent.children.find((c) => tree.nodes[c].uci === move.uci);
  if (existing) return { tree, id: existing };
  const id = `v${tree.seq}`;
  const node: TreeNode = { id, parent: parentId, fen: move.fen, uci: move.uci, san: move.san, ply: parent.ply + 1, main: false, children: [] };
  return {
    tree: {
      nodes: { ...tree.nodes, [id]: node, [parentId]: { ...parent, children: [...parent.children, id] } },
      root: tree.root,
      seq: tree.seq + 1,
    },
    id,
  };
}

/** Removes a side line from `id` on (the game's moves stay); returns where to go. */
export function deleteVariation(tree: MoveTree, id: string): { tree: MoveTree; id: string } {
  const node = tree.nodes[id];
  if (!node || node.main || !node.parent) return { tree, id };
  const nodes = { ...tree.nodes };
  const drop = (n: string) => {
    for (const c of nodes[n].children) drop(c);
    delete nodes[n];
  };
  drop(id);
  const parent = nodes[node.parent];
  nodes[node.parent] = { ...parent, children: parent.children.filter((c) => c !== id) };
  return { tree: { ...tree, nodes }, id: node.parent };
}

/** Node ids from the root to `id`. */
export function pathTo(tree: MoveTree, id: string): string[] {
  const out: string[] = [];
  let n: TreeNode | undefined = tree.nodes[id];
  while (n) {
    out.unshift(n.id);
    n = n.parent ? tree.nodes[n.parent] : undefined;
  }
  return out;
}

/** One move back (null at the root). */
export function prevNode(tree: MoveTree, id: string): string | null {
  return tree.nodes[id]?.parent ?? null;
}

/** One move forward along the line (null at its end). */
export function nextNode(tree: MoveTree, id: string): string | null {
  return tree.nodes[id]?.children[0] ?? null;
}

/** The end of the line through `id`. */
export function lineEnd(tree: MoveTree, id: string): string {
  let cur = id;
  for (let next = nextNode(tree, cur); next; next = nextNode(tree, cur)) cur = next;
  return cur;
}

/** "12. Nf3", "12… Nc6" (numbered) or "Nc6", from the position the move was played in. */
export function moveText(parentFen: string, san: string, numbered: boolean): string {
  const parts = parentFen.split(' ');
  const n = Number(parts[5]) || 1;
  if (parts[1] !== 'b') return `${n}. ${san}`;
  return numbered ? `${n}… ${san}` : san;
}

export interface NotationItem {
  id: string;
  text: string;
  main: boolean;
}

export interface NotationLine {
  /** 0 = the game, 1 = a side line, 2 = a side line inside one… */
  depth: number;
  items: NotationItem[];
}

/**
 * The move list as lines: the game, broken after any move that has side
 * lines, each side line right there (indented one deeper) and the game
 * carrying on after it with its move number again.
 */
export function notationLines(tree: MoveTree): NotationLine[] {
  const out: NotationLine[] = [];
  const item = (id: string, numbered: boolean): NotationItem => {
    const n = tree.nodes[id];
    return { id, text: moveText(tree.nodes[n.parent!].fen, n.san ?? '', numbered), main: n.main };
  };
  const follow = (fromId: string, depth: number, line: NotationLine, numberedFirst: boolean) => {
    let numbered = numberedFirst;
    let cur = tree.nodes[fromId];
    while (cur.children.length > 0) {
      const [cont, ...alts] = cur.children;
      line.items.push(item(cont, numbered));
      numbered = false;
      if (alts.length > 0) {
        out.push(line);
        for (const a of alts) {
          const side: NotationLine = { depth: depth + 1, items: [item(a, true)] };
          follow(a, depth + 1, side, false);
        }
        line = { depth, items: [] };
        numbered = true;
      }
      cur = tree.nodes[cont];
    }
    if (line.items.length > 0) out.push(line);
  };
  follow(tree.root, 0, { depth: 0, items: [] }, true);
  return out;
}
