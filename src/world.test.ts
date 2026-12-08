import { describe, expect, it } from 'vitest';
import { World } from './world';
import { inCamp, type Game } from './game';
import type { Monster } from './monsters';

function floorGame(): Game {
  return { ...inCamp(), phase: 'floor', run: 'r1', floor: 2, seed: 77, party: 2 };
}

function world(meId: number) {
  const w = new World();
  w.me = { id: meId, at: () => ({ x: 0, y: 0 }), alive: () => true };
  const kills: [Monster, number][] = [];
  w.onKill = (monster, by) => kills.push([monster, by]);
  w.enter(floorGame());
  return { w, kills };
}

describe('world', () => {
  it('lets the host feel the falls it decides, and tells them on', () => {
    const { w, kills } = world(1);
    const [first] = w.monsters.values();
    w.hostHits(1, [[first.id, 99999]]);
    expect(kills.map(([m, by]) => [m.id, m.kind, by])).toEqual([[first.id, first.kind, 1]]);
    expect(w.monsters.has(first.id)).toBe(false);
    expect(w.dead.has(first.id)).toBe(true);
    // A friend's blow on the same monster, a moment late, changes nothing.
    w.hostHits(2, [[first.id, 5]]);
    expect(kills).toHaveLength(1);
    const snap = w.snapshot();
    expect(snap?.ev).toContainEqual(['k', first.id, 1]);
  });

  it('gives the others the fall from the snapshot, once', () => {
    const host = world(1);
    const other = world(2);
    const [first] = host.w.monsters.values();
    host.w.hostHits(2, [[first.id, 99999]]);
    const snap = host.w.snapshot()!;
    const message = { t: 'm' as const, p: 'page', a: 1, ...snap };
    other.w.applySnap(message);
    other.w.applySnap(message);
    expect(other.kills.map(([m, by]) => [m.id, by])).toEqual([[first.id, 2]]);
    expect(other.w.dead.has(first.id)).toBe(true);
  });
});
