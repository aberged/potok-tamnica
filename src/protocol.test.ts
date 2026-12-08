import { describe, expect, it } from 'vitest';
import { deadSet, eventOf, eventRow, gameMessage, gameOf, newer, readDeadSet, readMessage } from './protocol';
import { inCamp } from './game';
import type { MonsterEvent } from './monsters';

const mark = { p: 'page1', a: 1000 };

describe('readMessage', () => {
  it('reads a player back as sent, and cuts numbers to size', () => {
    const sent = {
      t: 'p', ...mark, r: 'run', f: 3, x: 100.4, y: 200, vx: 5000, vy: -10, o: 314, hp: 500, mh: 90, c: 'archer', l: 4, s: 0, sk: 0, cp: 1,
      ev: [['h', 3, 12], ['s', 0, 100, 200, 1571], ['nonsense'], ['r', 7]],
    };
    const read = readMessage(sent);
    if (!read || read.t !== 'p') throw new Error('not a player');
    expect(read.x).toBe(100);
    expect(read.vx).toBe(2000);
    expect(read.hp).toBe(90);
    expect(read.ev).toEqual([['h', 3, 12], ['s', 0, 100, 200, 1571], ['r', 7]]);
  });

  it('refuses a class it does not know, a missing mark, and too many events', () => {
    const player = { t: 'p', ...mark, r: '', f: 0, x: 1, y: 1, vx: 0, vy: 0, o: 0, hp: 1, mh: 1, c: 'warrior', l: 1, s: 0, sk: 0, cp: 1, ev: [] };
    expect(readMessage(player)).not.toBeNull();
    expect(readMessage({ ...player, c: 'wizard' })).toBeNull();
    expect(readMessage({ ...player, p: '' })).toBeNull();
    expect(readMessage({ ...player, ev: Array.from({ length: 30 }, () => ['w', 0]) })).toBeNull();
    expect(readMessage('hello')).toBeNull();
  });

  it('reads the game back as the host keeps it', () => {
    const game = { ...inCamp(6), phase: 'floor' as const, run: 'abc', floor: 7, seed: 4_000_000_000, party: 3, count: 1500, countFor: 2 as const, bossDown: true };
    const read = readMessage(gameMessage(mark, game));
    expect(read && read.t === 'g' && gameOf(read)).toEqual(game);
  });

  it('reads a snapshot, dropping rows that make no sense', () => {
    const read = readMessage({ t: 'm', ...mark, r: 'abc', f: 2, dd: '0f1', ms: [[1, 10, 20, 30, 1], [2, 'x', 0, 0, 0]], ev: [['k', 4, 9], ['h', 1, 0, 5]] });
    expect(read && read.t === 'm' && read.ms).toEqual([[1, 10, 20, 30, 1]]);
    expect(read && read.t === 'm' && read.ev).toEqual([['k', 4, 9]]);
    expect(readMessage({ t: 'm', ...mark, r: 'abc', f: 2, dd: 'zz', ms: [], ev: [] })).toBeNull();
  });
});

describe('shapes', () => {
  it('writes the fallen as a bit set and reads them back', () => {
    const dead = new Set([0, 3, 4, 17, 200]);
    expect(readDeadSet(deadSet(dead))).toEqual(dead);
    expect(deadSet([])).toBe('');
  });

  it('turns monster events into rows and back', () => {
    const events: MonsterEvent[] = [
      { e: 'h', m: 1, to: 5, d: 7 },
      { e: 's', m: 2, x: 10, y: 20, a: 1.571, v: 250, d: 8 },
      { e: 'b', m: 3, x: 30, y: 40, r: 46, t: 900, d: 12 },
      { e: 'k', m: 4, by: 5 },
    ];
    expect(events.map((event) => eventOf(eventRow(event)))).toEqual(events);
  });

  it('lets the page that came in later win', () => {
    expect(newer({ p: 'a', a: 2 }, { p: 'z', a: 1 })).toBe(true);
    expect(newer({ p: 'b', a: 1 }, { p: 'a', a: 1 })).toBe(true);
    expect(newer({ p: 'a', a: 1 }, { p: 'a', a: 1 })).toBe(false);
  });
});
