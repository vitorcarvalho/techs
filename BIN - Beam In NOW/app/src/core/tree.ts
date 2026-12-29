// Relay-tree coordinator. It runs inside the broadcaster's browser, because the
// stream ends when the broadcaster leaves, so no outside server is needed to
// decide who relays to whom.

export interface TreeOptions {
  /** Hops below the broadcaster. Every hop re-encodes video and adds latency. */
  maxDepth: number;
  /** A node that has not reported within this window is removed. */
  staleAfterMs: number;
  /** An assignment that is not confirmed within this window is cancelled. */
  pendingTimeoutMs: number;
}

export const DEFAULT_TREE_OPTIONS: TreeOptions = {
  maxDepth: 6,
  staleAfterMs: 30_000,
  pendingTimeoutMs: 15_000,
};

interface TreeNode {
  id: string;
  parent: string | null;
  children: Set<string>;
  capacity: number;
  depth: number;
  joinedAt: number;
  lastSeen: number;
  /** True between assignment and the first report that confirms the link. */
  pending: boolean;
}

export interface Assignment {
  child: string;
  parent: string;
  depth: number;
}

export interface NodeReport {
  parent: string | null;
  children: string[];
  capacity: number;
}

export class TreeCoordinator {
  private readonly nodes = new Map<string, TreeNode>();
  readonly rootId: string;
  private readonly opts: TreeOptions;

  constructor(rootId: string, rootCapacity: number, opts: Partial<TreeOptions> = {}, now = Date.now()) {
    this.rootId = rootId;
    this.opts = { ...DEFAULT_TREE_OPTIONS, ...opts };
    this.nodes.set(rootId, {
      id: rootId,
      parent: null,
      children: new Set(),
      capacity: Math.max(0, rootCapacity),
      depth: 0,
      joinedAt: now,
      lastSeen: Number.POSITIVE_INFINITY,
      pending: false,
    });
  }

  /** Number of viewers, excluding the broadcaster. */
  get viewerCount(): number {
    return this.nodes.size - 1;
  }

  has(id: string): boolean {
    return this.nodes.has(id);
  }

  parentOf(id: string): string | null {
    return this.nodes.get(id)?.parent ?? null;
  }

  childrenOf(id: string): string[] {
    return [...(this.nodes.get(id)?.children ?? [])];
  }

  depthOf(id: string): number | undefined {
    return this.nodes.get(id)?.depth;
  }

  setRootCapacity(capacity: number): void {
    this.nodes.get(this.rootId)!.capacity = Math.max(0, capacity);
  }

  /** Place a new viewer, or re-place an existing one that asks again. */
  join(id: string, capacity: number, now = Date.now()): Assignment | null {
    if (id === this.rootId) return null;
    const existing = this.nodes.get(id);
    if (existing) {
      existing.capacity = Math.max(0, capacity);
      existing.lastSeen = now;
      return this.reattach(id, now);
    }
    const parent = this.pickParent(new Set([id]));
    if (!parent) return null;
    const node: TreeNode = {
      id,
      parent: parent.id,
      children: new Set(),
      capacity: Math.max(0, capacity),
      depth: parent.depth + 1,
      joinedAt: now,
      lastSeen: now,
      pending: true,
    };
    this.nodes.set(id, node);
    parent.children.add(id);
    return { child: id, parent: parent.id, depth: node.depth };
  }

  /**
   * A viewer lost its parent. It keeps its own subtree, so the new parent must
   * not be one of its descendants, or the tree would form a loop.
   */
  orphan(id: string, lostParent: string, now = Date.now()): Assignment | null {
    const node = this.nodes.get(id);
    if (!node) return null;
    node.lastSeen = now;
    if (node.parent === lostParent) {
      this.nodes.get(lostParent)?.children.delete(id);
      node.parent = null;
    }
    return this.reattach(id, now);
  }

  /** Reconcile with what a viewer says it is connected to. Reports are the source of truth. */
  report(id: string, report: NodeReport, now = Date.now()): void {
    const node = this.nodes.get(id);
    if (!node) return;
    node.lastSeen = now;
    node.capacity = Math.max(0, report.capacity);
    if (report.parent && report.parent === node.parent) node.pending = false;
    const claimed = new Set(report.children.filter((c) => this.nodes.has(c)));
    for (const child of [...node.children]) {
      const childNode = this.nodes.get(child);
      // Keep pending children: the parent may not have connected them yet.
      if (!claimed.has(child) && childNode && !childNode.pending) {
        node.children.delete(child);
        if (childNode.parent === id) childNode.parent = null;
      }
    }
  }

  leave(id: string): string[] {
    const node = this.nodes.get(id);
    if (!node || id === this.rootId) return [];
    if (node.parent) this.nodes.get(node.parent)?.children.delete(id);
    const orphans = [...node.children];
    for (const child of orphans) {
      const c = this.nodes.get(child);
      if (c) c.parent = null;
    }
    this.nodes.delete(id);
    return orphans;
  }

  /** Remove silent nodes and cancel stale assignments. Returns removed ids. */
  prune(now = Date.now()): string[] {
    const removed: string[] = [];
    for (const node of [...this.nodes.values()]) {
      if (node.id === this.rootId) continue;
      const silentFor = now - node.lastSeen;
      const stalePending = node.pending && silentFor > this.opts.pendingTimeoutMs;
      if (silentFor > this.opts.staleAfterMs || stalePending) {
        this.leave(node.id);
        removed.push(node.id);
      }
    }
    return removed;
  }

  /** Viewers that currently have no parent and need a new assignment. */
  detached(): string[] {
    return [...this.nodes.values()].filter((n) => n.id !== this.rootId && n.parent === null).map((n) => n.id);
  }

  private reattach(id: string, now: number): Assignment | null {
    const node = this.nodes.get(id)!;
    if (node.parent) {
      // Already placed: confirm the current parent rather than churn the tree.
      return { child: id, parent: node.parent, depth: node.depth };
    }
    const exclude = this.subtree(id);
    const parent = this.pickParent(exclude, this.subtreeHeight(id));
    if (!parent) return null;
    node.parent = parent.id;
    node.pending = true;
    node.lastSeen = now;
    parent.children.add(id);
    this.setDepth(id, parent.depth + 1);
    return { child: id, parent: parent.id, depth: node.depth };
  }

  private pickParent(exclude: Set<string>, extraHeight = 0): TreeNode | null {
    let best: TreeNode | null = null;
    for (const node of this.nodes.values()) {
      if (exclude.has(node.id)) continue;
      const free = node.capacity - node.children.size;
      if (free <= 0) continue;
      if (node.depth + 1 + extraHeight > this.opts.maxDepth) continue;
      if (node.pending && node.id !== this.rootId) continue;
      if (!best || this.better(node, best)) best = node;
    }
    return best;
  }

  /** Shallow first, then most free slots, then the longest-lived node. */
  private better(a: TreeNode, b: TreeNode): boolean {
    if (a.depth !== b.depth) return a.depth < b.depth;
    const fa = a.capacity - a.children.size;
    const fb = b.capacity - b.children.size;
    if (fa !== fb) return fa > fb;
    return a.joinedAt < b.joinedAt;
  }

  private subtree(id: string): Set<string> {
    const out = new Set<string>();
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop()!;
      if (out.has(cur)) continue;
      out.add(cur);
      for (const c of this.nodes.get(cur)?.children ?? []) stack.push(c);
    }
    return out;
  }

  private subtreeHeight(id: string): number {
    const node = this.nodes.get(id);
    if (!node || node.children.size === 0) return 0;
    let h = 0;
    for (const c of node.children) h = Math.max(h, 1 + this.subtreeHeight(c));
    return h;
  }

  private setDepth(id: string, depth: number): void {
    const node = this.nodes.get(id);
    if (!node) return;
    node.depth = depth;
    for (const c of node.children) this.setDepth(c, depth + 1);
  }
}
