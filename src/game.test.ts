import { describe, expect, it } from 'vitest';
import {
  COUNT_DESCEND,
  COUNT_NONE,
  COUNT_STAIRS,
  COUNT_UP,
  DESCEND_MS,
  STAIRS_MS,
  WIPE_MS,
  decideGame,
  inCamp,
  startFloor,
  tickGame,
  type Game,
  type Member,
} from './game';
import { campLevel, centerOf, floorLevel, type Level } from './dungeon';

const camp = campLevel();
const portal = centerOf(camp.exit!);

function member(id: number, at: { x: number; y: number }, extra: Partial<Member> = {}): Member {
  return { id, x: at.x, y: at.y, alive: true, run: '', floor: 0, cp: 1, ...extra };
}

let seeds = 100;
const seed = () => seeds++;
const name = () => 'run' + seeds;

function run(game: Game, members: Member[], level: Level, ms: number, bossAlive = true): Game {
  let current = game;
  for (let t = 0; t < ms; t += 100) current = decideGame(tickGame(current, 100), members, level, bossAlive, seed, name).game;
  return current;
}

describe('camp', () => {
  it('counts down when everyone stands on the portal, and goes down after it', () => {
    const members = [member(1, portal), member(2, { x: portal.x + 10, y: portal.y })];
    const first = decideGame(inCamp(), members, camp, true, seed, name);
    expect(first.changed).toBe(true);
    expect(first.game.countFor).toBe(COUNT_DESCEND);
    expect(first.game.count).toBe(DESCEND_MS);

    const down = run(first.game, members, camp, DESCEND_MS + 200);
    expect(down.phase).toBe('floor');
    expect(down.floor).toBe(1);
    expect(down.run).not.toBe('');
    expect(down.party).toBe(2);
  });

  it('stops counting when someone steps off', () => {
    const counting = decideGame(inCamp(), [member(1, portal)], camp, true, seed, name).game;
    const off = decideGame(counting, [member(1, portal), member(2, camp.start)], camp, true, seed, name);
    expect(off.game.countFor).toBe(COUNT_NONE);
    expect(off.game.phase).toBe('camp');
  });

  it('starts at the deepest floor everyone may start at, or the host’s pick above it', () => {
    const members = [member(1, portal, { cp: 11 }), member(2, portal, { cp: 6 })];
    expect(startFloor(inCamp(), members)).toBe(6);
    expect(startFloor(inCamp(1), members)).toBe(1);
    expect(startFloor(inCamp(11), members)).toBe(6);
  });
});

describe('floor', () => {
  const level = floorLevel(5, 2);
  const onFloor: Game = { ...inCamp(), phase: 'floor', run: 'r1', floor: 2, seed: 5, party: 1 };
  const stairs = centerOf(level.exit!);
  const up = centerOf(level.up!);
  const there = (id: number, at: { x: number; y: number }, extra: Partial<Member> = {}) =>
    member(id, at, { run: 'r1', floor: 2, ...extra });

  it('goes down the stairs when every living player stands on them', () => {
    const members = [there(1, stairs), there(2, level.start, { alive: false })];
    const counting = decideGame(onFloor, members, level, true, seed, name).game;
    expect(counting.countFor).toBe(COUNT_STAIRS);
    const next = run(counting, members, level, STAIRS_MS + 200);
    expect(next.floor).toBe(3);
    expect(next.run).toBe('r1');
    expect(next.seed).not.toBe(5);
  });

  it('goes back to the camp from the way up', () => {
    const members = [there(1, up)];
    const counting = decideGame(onFloor, members, level, true, seed, name).game;
    expect(counting.countFor).toBe(COUNT_UP);
    expect(run(counting, members, level, STAIRS_MS + 200).phase).toBe('camp');
  });

  it('does not count a page still on the floor before', () => {
    const members = [there(1, stairs), member(2, level.start, { run: 'r1', floor: 1 })];
    expect(decideGame(onFloor, members, level, true, seed, name).game.countFor).toBe(COUNT_STAIRS);
  });

  it('falls back to the camp when everyone is down', () => {
    const wiped = decideGame(onFloor, [there(1, stairs, { alive: false })], level, true, seed, name).game;
    expect(wiped.phase).toBe('wipe');
    expect(wiped.left).toBe(WIPE_MS);
    expect(run(wiped, [], level, WIPE_MS + 200).phase).toBe('camp');
  });

  it('keeps a guardian’s stairs shut until it falls', () => {
    const boss = floorLevel(5, 5);
    const game: Game = { ...onFloor, floor: 5 };
    const members = [member(1, centerOf(boss.exit!), { run: 'r1', floor: 5 })];
    expect(decideGame(game, members, boss, true, seed, name).game.countFor).toBe(COUNT_NONE);
    const fallen = decideGame(game, members, boss, false, seed, name).game;
    expect(fallen.bossDown).toBe(true);
    expect(fallen.countFor).toBe(COUNT_STAIRS);
  });
});
