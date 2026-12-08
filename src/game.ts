// The party's game, as the host keeps it and every page follows it: the camp,
// a floor of a descent, or a fallen party on its way back. Pure functions:
// the host runs `decideGame`, every page runs `tickGame`.

import { onRect, type Level } from './dungeon';
import { freshSeed, randomId } from './rng';

export type Phase = 'camp' | 'floor' | 'wipe';

/** What a countdown leads to. */
export const COUNT_NONE = 0;
export const COUNT_DESCEND = 1;
export const COUNT_STAIRS = 2;
export const COUNT_UP = 3;
export type CountFor = typeof COUNT_NONE | typeof COUNT_DESCEND | typeof COUNT_STAIRS | typeof COUNT_UP;

export const DESCEND_MS = 3_000;
export const STAIRS_MS = 2_000;
export const WIPE_MS = 4_000;
export const MAX_FLOOR = 999;

export type Game = {
  phase: Phase;
  /** Names a descent, from the camp to the camp again: '' in the camp. */
  run: string;
  /** 0 in the camp. */
  floor: number;
  /** The floor's rooms and monsters come from it. */
  seed: number;
  /** How many the floor's monsters were made for. */
  party: number;
  /** Ms left of a countdown, and what it leads to. */
  count: number;
  countFor: CountFor;
  /** In `wipe`, ms until the camp. */
  left: number;
  /** The floor's guardian fell: its stairs are open. */
  bossDown: boolean;
  /** The floor the host picked to start from; 0 is the deepest all present may start at. */
  start: number;
};

export function inCamp(start = 0): Game {
  return { phase: 'camp', run: '', floor: 0, seed: 0, party: 1, count: 0, countFor: COUNT_NONE, left: 0, bossDown: false, start };
}

/** The same descent, floor and seed: the same place. */
export function samePlace(a: Game, b: Game): boolean {
  return a.phase === b.phase && a.run === b.run && a.floor === b.floor && a.seed === b.seed;
}

/** Time passing, the same on every page. */
export function tickGame(game: Game, dtMs: number): Game {
  if (game.count <= 0 && game.left <= 0) return game;
  return { ...game, count: Math.max(0, game.count - dtMs), left: Math.max(0, game.left - dtMs) };
}

/** A player as the host sees them. */
export type Member = {
  id: number;
  x: number;
  y: number;
  alive: boolean;
  /** Where their page says it is: a page that has not caught up yet is not counted. */
  run: string;
  floor: number;
  /** The deepest floor their descent may start at. */
  cp: number;
};

export type Decision = { game: Game; changed: boolean };

/** The deepest floor everyone present may start a descent at. */
export function commonStart(members: readonly Member[]): number {
  if (members.length === 0) return 1;
  return Math.max(1, Math.min(...members.map((m) => m.cp)));
}

/** The floor a descent starts at: the host's pick, no deeper than everyone may go. */
export function startFloor(game: Game, members: readonly Member[]): number {
  const deepest = commonStart(members);
  return game.start > 0 ? Math.min(game.start, deepest) : deepest;
}

function counting(game: Game, wanted: boolean, countFor: CountFor, ms: number): Decision {
  if (wanted && game.countFor !== countFor) return { game: { ...game, count: ms, countFor }, changed: true };
  if (!wanted && game.countFor === countFor) return { game: { ...game, count: 0, countFor: COUNT_NONE }, changed: true };
  return { game, changed: false };
}

/**
 * What only the host decides, after `tickGame`: going down from the camp
 * when everyone stands on the portal, down the stairs or back up when every
 * living player stands there, the guardian's fall, and the party's fall.
 * `level` is the place of `game`; `bossAlive` whether its guardian still is.
 */
export function decideGame(
  game: Game,
  members: readonly Member[],
  level: Level,
  bossAlive: boolean,
  seed: () => number = freshSeed,
  name: () => string = randomId,
): Decision {
  if (game.phase === 'wipe') {
    return game.left > 0 ? { game, changed: false } : { game: inCamp(game.start), changed: true };
  }

  if (game.phase === 'camp') {
    const here = members.filter((m) => m.floor === 0);
    const ready = here.length > 0 && here.length === members.length && here.every((m) => onRect(level.exit, m));
    const decision = counting(game, ready, COUNT_DESCEND, DESCEND_MS);
    if (decision.game.countFor === COUNT_DESCEND && decision.game.count <= 0 && ready) {
      return {
        game: {
          ...inCamp(game.start),
          phase: 'floor',
          run: name(),
          floor: startFloor(game, members),
          seed: seed(),
          party: Math.max(1, members.length),
        },
        changed: true,
      };
    }
    return decision;
  }

  // On a floor: only who is already there counts.
  const there = members.filter((m) => m.run === game.run && m.floor === game.floor);
  if (there.length === 0) return { game, changed: false };

  let current = game;
  let changed = false;
  if (level.boss && !bossAlive && !current.bossDown) {
    current = { ...current, bossDown: true };
    changed = true;
  }

  const alive = there.filter((m) => m.alive);
  if (alive.length === 0) {
    return { game: { ...current, phase: 'wipe', count: 0, countFor: COUNT_NONE, left: WIPE_MS }, changed: true };
  }

  const stairsOpen = !level.boss || current.bossDown;
  const onStairs = stairsOpen && alive.every((m) => onRect(level.exit, m));
  const onUp = alive.every((m) => onRect(level.up, m));

  const want: CountFor = onStairs ? COUNT_STAIRS : onUp ? COUNT_UP : COUNT_NONE;
  if (want !== current.countFor) {
    return { game: { ...current, count: want === COUNT_NONE ? 0 : STAIRS_MS, countFor: want }, changed: true };
  }

  if (want !== COUNT_NONE && current.count <= 0) {
    if (want === COUNT_UP) return { game: inCamp(current.start), changed: true };
    if (current.floor >= MAX_FLOOR) return { game: current, changed };
    return {
      game: {
        ...current,
        floor: current.floor + 1,
        seed: seed(),
        party: Math.max(1, members.length),
        count: 0,
        countFor: COUNT_NONE,
        bossDown: false,
      },
      changed: true,
    };
  }

  return { game: current, changed };
}
