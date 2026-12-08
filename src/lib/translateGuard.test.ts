import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Just enough of the DOM's Node to show the guard's behaviour (vitest runs in node). */
class FakeNode {
  parentNode: FakeNode | null = null;
  children: FakeNode[] = [];

  removeChild(child: FakeNode): FakeNode {
    const i = this.children.indexOf(child);
    if (i < 0) throw new Error('NotFoundError: The node to be removed is not a child of this node.');
    this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }

  insertBefore(node: FakeNode, ref: FakeNode | null): FakeNode {
    const i = ref ? this.children.indexOf(ref) : this.children.length;
    if (i < 0) throw new Error('NotFoundError: The node before which the new node is to be inserted is not a child.');
    this.children.splice(i, 0, node);
    node.parentNode = this;
    return node;
  }

  append(node: FakeNode) {
    return this.insertBefore(node, null);
  }
}

const g = globalThis as unknown as { Node?: unknown };
let savedNode: unknown;

beforeEach(async () => {
  savedNode = g.Node;
  g.Node = FakeNode;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.resetModules();
  const { installTranslateGuard } = await import('./translateGuard');
  installTranslateGuard();
});

afterEach(() => {
  g.Node = savedNode;
  vi.restoreAllMocks();
});

describe('installTranslateGuard', () => {
  it('still removes and inserts real children normally', () => {
    const parent = new FakeNode();
    const a = parent.append(new FakeNode());
    const b = parent.insertBefore(new FakeNode(), a);
    expect(parent.children).toEqual([b, a]);
    expect(parent.removeChild(a)).toBe(a);
    expect(parent.children).toEqual([b]);
  });

  it('skips removing a node a translator already moved, instead of throwing', () => {
    const parent = new FakeNode();
    const text = parent.append(new FakeNode());
    // Google Translate wraps the text node in its own <font>.
    const font = new FakeNode();
    parent.removeChild(text);
    font.append(text);
    parent.append(font);

    expect(() => parent.removeChild(text)).not.toThrow();
    expect(parent.children).toEqual([font]);
  });

  it('skips inserting before a reference that is no longer a child, instead of throwing', () => {
    const parent = new FakeNode();
    const stale = new FakeNode();
    const node = new FakeNode();
    expect(() => parent.insertBefore(node, stale)).not.toThrow();
    expect(parent.children).toEqual([]);
  });
});
