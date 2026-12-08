import { describe, expect, it } from 'vitest';
import { flowField, floorLevel, TILE, type Level } from './dungeon';
import { KINDS, hpScale, hurt, spawnMonsters, stepMonsters, type Monster, type MonsterEvent, type Prey } from './monsters';
import { circleHits, reduced, shot, shotTouches, stepShot, swingHits } from './combat';

/** A floor with one monster of `kind` and a player some tiles away in the same room. */
function arena(kind: Monster['kind'], gapTiles: number): { level: Level; monsters: Map<number, Monster>; prey: Prey } {
  for (let seed = 1; seed < 400; seed++) {
    const level = floorLevel(seed, 4);
    const room = level.rooms.find((r) => r.w >= gapTiles + 3 && level.rooms.indexOf(r) !== 0);
    if (!room) continue;
    const y = (room.y + Math.floor(room.h / 2) + 0.5) * TILE;
    const x = (room.x + 1.5) * TILE;
    level.spawns = [{ id: 0, kind, x, y }];
    const monsters = spawnMonsters(level, 1);
    return { level, monsters, prey: { id: 9, x: x + gapTiles * TILE, y, alive: true, taunt: false } };
  }
  throw new Error('no room');
}

function hunt(level: Level, monsters: Map<number, Monster>, prey: Prey[], ms: number): MonsterEvent[] {
  const events: MonsterEvent[] = [];
  const field = flowField(level, prey.filter((p) => p.alive));
  for (let t = 0; t < ms; t += 1000 / 60) events.push(...stepMonsters(level, monsters, prey, field, 1000 / 60));
  return events;
}

describe('monsters', () => {
  it('sleep until a player comes near, then hunt and strike', () => {
    const { level, monsters, prey } = arena('crawler', 4);
    const far = { ...prey, x: prey.x + 4000 };
    hunt(level, monsters, [far], 1000);
    expect(monsters.get(0)!.awake).toBe(false);

    const events = hunt(level, monsters, [prey], 8000);
    expect(monsters.get(0)!.awake).toBe(true);
    expect(events.some((e) => e.e === 'h' && e.to === 9)).toBe(true);
  });

  it('shoot from afar when they are archers', () => {
    const { level, monsters, prey } = arena('archer', 6);
    const events = hunt(level, monsters, [prey], 4000);
    expect(events.some((e) => e.e === 's')).toBe(true);
    expect(events.some((e) => e.e === 'h')).toBe(false);
  });

  it('leave a fallen player alone', () => {
    const { level, monsters, prey } = arena('crawler', 2);
    const events = hunt(level, monsters, [{ ...prey, alive: false }], 4000);
    expect(events).toEqual([]);
  });

  it('fall to blows, once, naming who struck last', () => {
    const { monsters } = arena('bat', 3);
    const bat = monsters.get(0)!;
    expect(hurt(monsters, 0, bat.max - 1, 9)).toBeNull();
    expect(bat.awake).toBe(true);
    expect(hurt(monsters, 0, 5, 7)).toEqual({ e: 'k', m: 0, by: 7 });
    expect(monsters.has(0)).toBe(false);
    expect(hurt(monsters, 0, 5, 7)).toBeNull();
  });

  it('grow tougher deeper and with more players', () => {
    expect(hpScale(5, 1)).toBeGreaterThan(hpScale(1, 1));
    expect(hpScale(1, 3)).toBeGreaterThan(hpScale(1, 1));
    expect(Math.round(KINDS.crawler.hp * hpScale(1, 1))).toBe(KINDS.crawler.hp);
  });
});

describe('combat', () => {
  const targets = [
    { id: 1, kind: 'crawler' as const, x: 40, y: 0 },
    { id: 2, kind: 'crawler' as const, x: -40, y: 0 },
    { id: 3, kind: 'crawler' as const, x: 200, y: 0 },
  ];

  it('reaches what is in front with a swing, not behind or far', () => {
    expect(swingHits({ x: 0, y: 0 }, 0, 48, 1.9, targets)).toEqual([1]);
    expect(swingHits({ x: 0, y: 0 }, Math.PI, 48, 1.9, targets)).toEqual([2]);
  });

  it('burns everything in a circle', () => {
    expect(circleHits({ x: 0, y: 0 }, 30, targets).sort()).toEqual([1, 2]);
  });

  it('flies a shot until it touches a monster or a wall', () => {
    const level = floorLevel(3, 1);
    const room = level.rooms[0];
    const from = { x: (room.x + 1) * TILE, y: (room.y + 1) * TILE };
    const s = shot(from, 0, 400, 1000, 'arrow', 'mine', 10);
    const near = [{ id: 5, kind: 'crawler' as const, x: from.x + 60, y: from.y }];
    let touched: number | null = null;
    for (let t = 0; t < 1000 && touched === null && stepShot(level, s, 16); t += 16) touched = shotTouches(s, near);
    expect(touched).toBe(5);

    const wall = shot(from, Math.PI, 400, 1000, 'arrow', 'mine', 10);
    let flying = true;
    for (let t = 0; t < 1000 && flying; t += 16) flying = stepShot(level, wall, 16);
    expect(flying).toBe(false);
    expect(wall.left).toBeGreaterThan(0);
  });

  it('lets armour and the shield take off part of a blow, never all of it', () => {
    expect(reduced(20, 0, 0)).toBe(20);
    expect(reduced(20, 0.5, 0)).toBe(10);
    expect(reduced(20, 0.5, 0.6)).toBe(4);
    expect(reduced(1, 0.9, 0.9)).toBe(1);
  });
});
