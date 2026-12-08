/**
 * Browser page translation (Chrome's Google Translate, Edge, Safari) swaps the
 * app's text nodes for its own `<font>` wrappers. React still holds the old
 * nodes, so its next commit calls `removeChild` / `insertBefore` with a node
 * that is no longer a child of that parent, the DOM throws `NotFoundError`, and
 * the root ErrorBoundary replaces the whole app (facebook/react#11538; PostHog
 * triage 2026-12-07). Here a mismatched call is skipped: the stale node is
 * already gone from the page, so the screen stays correct, and translation
 * keeps working (`translate="no"` would take it away from the people who need it).
 *
 * Install once, before the first render.
 */

let installed = false;

export function installTranslateGuard(): void {
  if (installed || typeof Node !== 'function' || !Node.prototype) return;
  installed = true;

  const proto = Node.prototype;
  const originalRemoveChild = proto.removeChild;
  const originalInsertBefore = proto.insertBefore;

  proto.removeChild = function removeChild<T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) {
      console.warn('[translateGuard] skipped removeChild of a node from another parent', child);
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  proto.insertBefore = function insertBefore<T extends Node>(this: Node, node: T, ref: Node | null): T {
    if (ref && ref.parentNode !== this) {
      // Same choice as the widely used workaround: skip rather than guess a position.
      console.warn('[translateGuard] skipped insertBefore with a reference from another parent', ref);
      return node;
    }
    return originalInsertBefore.call(this, node, ref) as T;
  };
}
