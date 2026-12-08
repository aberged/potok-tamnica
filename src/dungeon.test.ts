import { describe, expect, it } from 'vitest';
import {
  FLOOR,
  STAIRS,
  TILE,
  UNREACHED,
  UP,
  campLevel,
  centerOf,
  collide,
  downhill,
  flowField,
  floorLevel,
  lineOfSight,
  onRect,
  solidAt,
  spawnPoint,
  tileAt,
} from './dungeon';

describe('floorLevel', () => {
  it('makes the same floor from the same seed, and another from another', () => {
    const a = floorLevel(1234, 3);
    const b = floorLevel(1234, 3);
    const c = floorLevel(1235, 3);
    expect(Array.from(a.tiles)).toEqual(Array.from(b.tiles));
    expect(a.spawns).toEqual(b.spawns);
    expect(Array.from(a.tiles)).not.toEqual(Array.from(c.tiles));
  });

  it('reaches the stairs and every room from the way in, over many seeds', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const level = floorLevel(seed * 7919, 1 + (seed % 12));
      expect(level.rooms.length).toBeGreaterThanOrEqual(5);
      const field = flowField(level, [level.start]);
      const reach = (x: number, y: number) => field[Math.floor(y / TILE) * level.w + Math.floor(x / TILE)];
      expect(reach(level.start.x, level.start.y)).toBe(0);
      const exit = centerOf(level.exit!);
      expect(reach(exit.x, exit.y)).not.toBe(UNREACHED);
      for (const room of level.rooms) expect(reach(centerOf(room).x, centerOf(room).y)).not.toBe(UNREACHED);
      for (const spawn of level.spawns) {
        expect(solidAt(level, spawn.x, spawn.y)).toBe(false);
        expect(reach(spawn.x, spawn.y)).not.toBe(UNREACHED);
      }
    }
  });

  it('puts the stairs and the way up on their tiles, the start on plain floor', () => {
    const level = floorLevel(42, 2);
    const exit = level.exit!;
    const up = level.up!;
    expect(tileAt(level, exit.x, exit.y)).toBe(STAIRS);
    expect(tileAt(level, up.x + 1, up.y + 1)).toBe(UP);
    expect(onRect(level.up, level.start)).toBe(false);
    for (let i = 0; i < 6; i++) {
      const p = spawnPoint(level, i);
      expect(tileAt(level, Math.floor(p.x / TILE), Math.floor(p.y / TILE))).toBe(FLOOR);
      expect(onRect(level.up, p)).toBe(false);
    }
  });

  it('gives every fifth floor a guardian by the stairs, and no other', () => {
    expect(floorLevel(9, 5).spawns.filter((s) => s.kind === 'guardian')).toHaveLength(1);
    expect(floorLevel(9, 5).boss).toBe(true);
    expect(floorLevel(9, 4).spawns.some((s) => s.kind === 'guardian')).toBe(false);
  });

  it('sends only crawlers and bats on the first floor', () => {
    const kinds = new Set(floorLevel(77, 1).spawns.map((s) => s.kind));
    expect([...kinds].every((kind) => kind === 'crawler' || kind === 'bat')).toBe(true);
  });
});

describe('camp', () => {
  it('has its portal, smith and statue, and nobody starts on the portal', () => {
    const camp = campLevel();
    expect(camp.exit).not.toBeNull();
    expect(camp.smith).not.toBeNull();
    expect(camp.statue).not.toBeNull();
    for (let i = 0; i < 6; i++) expect(onRect(camp.exit, spawnPoint(camp, i))).toBe(false);
  });
});

describe('moving', () => {
  it('keeps a body out of walls and takes off the speed into them', () => {
    const camp = campLevel();
    const out = collide(camp, { x: TILE + 3, y: 5 * TILE, vx: -100, vy: 0 }, 11);
    expect(out.x).toBeGreaterThanOrEqual(TILE + 11 - 0.001);
    expect(out.vx).toBe(0);
  });

  it('sees across open floor and not through a wall', () => {
    const camp = campLevel();
    expect(lineOfSight(camp, { x: 3 * TILE, y: 8 * TILE }, { x: 10 * TILE, y: 8 * TILE })).toBe(true);
    expect(lineOfSight(camp, { x: 13.5 * TILE, y: 2 * TILE }, { x: 13.5 * TILE, y: 4.5 * TILE })).toBe(false);
  });

  it('points downhill toward the source', () => {
    const camp = campLevel();
    const field = flowField(camp, [{ x: 20 * TILE, y: 8 * TILE }]);
    const next = downhill(camp, field, { x: 5.5 * TILE, y: 8.5 * TILE });
    expect(next).not.toBeNull();
    expect(next!.x).toBeGreaterThan(5.5 * TILE);
  });
});
