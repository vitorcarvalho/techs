import { describe, expect, it } from 'vitest';
import { TreeCoordinator } from '../src/core/tree';

const id = (n: number) => n.toString(16).padStart(64, '0');
const ROOT = 'f'.repeat(64);

const capacities = new Map<string, number>();

function confirm(tree: TreeCoordinator, child: string, now = 0) {
  const capacity = capacities.get(child) ?? 3;
  tree.report(child, { parent: tree.parentOf(child), children: tree.childrenOf(child), capacity }, now);
}

function join(tree: TreeCoordinator, child: string, capacity: number, now = 0) {
  capacities.set(child, capacity);
  return tree.join(child, capacity, now);
}

describe('TreeCoordinator', () => {
  it('fills the broadcaster first, then the shallowest relay', () => {
    const tree = new TreeCoordinator(ROOT, 2, {}, 0);
    expect(join(tree, id(1), 3, 0)?.parent).toBe(ROOT);
    expect(join(tree, id(2), 3, 0)?.parent).toBe(ROOT);
    confirm(tree, id(1));
    confirm(tree, id(2));
    const third = join(tree, id(3), 0, 0);
    expect([id(1), id(2)]).toContain(third?.parent);
    expect(third?.depth).toBe(2);
  });

  it('does not attach new viewers under an unconfirmed relay', () => {
    const tree = new TreeCoordinator(ROOT, 1, {}, 0);
    join(tree, id(1), 3, 0);
    expect(join(tree, id(2), 3, 0)).toBeNull();
    confirm(tree, id(1));
    expect(join(tree, id(2), 3, 0)?.parent).toBe(id(1));
  });

  it('returns null when every slot is taken', () => {
    const tree = new TreeCoordinator(ROOT, 1, {}, 0);
    join(tree, id(1), 0, 0);
    confirm(tree, id(1));
    expect(join(tree, id(2), 0, 0)).toBeNull();
  });

  it('respects the maximum depth', () => {
    const tree = new TreeCoordinator(ROOT, 1, { maxDepth: 2 }, 0);
    join(tree, id(1), 1, 0);
    confirm(tree, id(1));
    join(tree, id(2), 1, 0);
    confirm(tree, id(2));
    expect(join(tree, id(3), 1, 0)).toBeNull();
  });

  it('re-parents an orphan without creating a loop', () => {
    const tree = new TreeCoordinator(ROOT, 2, {}, 0);
    join(tree, id(1), 2, 0); confirm(tree, id(1));
    join(tree, id(2), 2, 0); confirm(tree, id(2));
    // id(3) and id(4) hang under id(1).
    join(tree, id(3), 2, 0); confirm(tree, id(3));
    join(tree, id(4), 2, 0); confirm(tree, id(4));
    const under1 = tree.childrenOf(id(1));
    const sub = under1[0];
    join(tree, id(5), 2, 0);
    // Force id(5) under `sub` if possible, then orphan `sub` from id(1).
    const lost = tree.parentOf(sub)!;
    const re = tree.orphan(sub, lost, 1);
    expect(re).not.toBeNull();
    expect(re!.parent).not.toBe(sub);
    expect(tree.childrenOf(sub)).not.toContain(re!.parent);
  });

  it('leave orphans children and prune removes silent nodes', () => {
    const tree = new TreeCoordinator(ROOT, 1, { staleAfterMs: 1000 }, 0);
    join(tree, id(1), 1, 0); confirm(tree, id(1), 0);
    join(tree, id(2), 1, 0); confirm(tree, id(2), 0);
    expect(tree.leave(id(1))).toEqual([id(2)]);
    expect(tree.detached()).toEqual([id(2)]);
    expect(tree.prune(5000)).toEqual([id(2)]);
    expect(tree.viewerCount).toBe(0);
  });

  it('cancels assignments that are never confirmed', () => {
    const tree = new TreeCoordinator(ROOT, 1, { pendingTimeoutMs: 100 }, 0);
    join(tree, id(1), 1, 0);
    expect(tree.prune(500)).toEqual([id(1)]);
    expect(join(tree, id(2), 1, 600)?.parent).toBe(ROOT);
  });

  it('drops children that a relay no longer reports', () => {
    const tree = new TreeCoordinator(ROOT, 1, {}, 0);
    join(tree, id(1), 2, 0); confirm(tree, id(1));
    join(tree, id(2), 0, 0); confirm(tree, id(2));
    tree.report(id(1), { parent: ROOT, children: [], capacity: 2 }, 1);
    expect(tree.childrenOf(id(1))).toEqual([]);
    expect(tree.detached()).toEqual([id(2)]);
  });

  it('scales to a hundred viewers within depth', () => {
    const tree = new TreeCoordinator(ROOT, 2, { maxDepth: 6 }, 0);
    let placed = 0;
    for (let i = 1; i <= 100; i++) {
      const a = join(tree, id(i), i % 3 === 0 ? 0 : 3, 0);
      if (a) { placed++; confirm(tree, id(i)); }
    }
    expect(placed).toBe(100);
    for (let i = 1; i <= 100; i++) expect(tree.depthOf(id(i))!).toBeLessThanOrEqual(6);
  });
});
