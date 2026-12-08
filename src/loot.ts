// Loot is each player's own: every page rolls its player's drops from the
// run, the floor, the monster and the profile, so nobody takes anything
// from anybody, and no message is needed for it.

import { KINDS, type MonsterKind } from './monsters';
import { QUALITIES, SLOTS, type Item, type Slot } from './hero';
import { between, hash, mulberry32, weighted } from './rng';

export type Drop =
  | { kind: 'gold'; n: number }
  | { kind: 'potion' }
  | { kind: 'item'; slot: Slot; item: Item };

const QUALITY_WEIGHTS: readonly (readonly [number, number])[] = [
  [0, 50],
  [1, 30],
  [2, 14],
  [3, 5],
  [4, 1],
];

export function rollDrops(run: string, floor: number, monsterId: number, kind: MonsterKind, me: number): Drop[] {
  const random = mulberry32(hash('loot', run, floor, monsterId, me));
  const boss = kind === 'guardian';
  const drops: Drop[] = [];

  const gold = Math.round(KINDS[kind].gold * (1 + 0.2 * (floor - 1)) * (0.6 + random() * 0.8));
  if (gold > 0) drops.push({ kind: 'gold', n: gold });
  if (boss || random() < 0.1) drops.push({ kind: 'potion' });
  if (boss || random() < 0.09) {
    const slot = SLOTS[Math.floor(random() * SLOTS.length)];
    const rolled = weighted(random, QUALITY_WEIGHTS);
    const q = Math.min(QUALITIES - 1, boss ? Math.max(2, rolled) : rolled);
    drops.push({ kind: 'item', slot, item: { q, l: Math.max(1, floor + between(random, -1, 1)) } });
  }
  return drops;
}
