/**
 * Safe DOM Mutation Guards for React
 * Prevents fatal DOMException NotFoundError ("Falha ao executar 'removeChild' em 'Node'")
 * caused by Google Chrome Translate, Safari translation, or third-party extensions
 * modifying or wrapping DOM text nodes inside <font> tags or replacing nodes.
 */
if (typeof Node !== "undefined" && Node.prototype) {
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if (child.parentNode !== this) {
      if (console && typeof console.warn === "function") {
        console.warn(
          "[DOM Guard] Prevented removeChild crash: child is not a direct child of parent.",
          this,
          child,
        );
      }
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(
    newNode: T,
    referenceNode: Node | null,
  ): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      if (console && typeof console.warn === "function") {
        console.warn(
          "[DOM Guard] Prevented insertBefore crash: referenceNode is not a child of parent.",
          this,
          referenceNode,
        );
      }
      return this.appendChild(newNode) as T;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

export {};
