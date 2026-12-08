// The monsters: what each kind can do, and how they hunt. Only the host runs
// `stepMonsters`; the other pages draw what the host's snapshots say.

import { collide, downhill, lineOfSight, move, type Level } from './dungeon';
import { approach, distance, type Point } from './geometry';

export type MonsterKind = 'crawler' | 'bat' | 'archer' | 'warlock' | 'guardian';
export const MONSTER_KINDS: readonly MonsterKind[] = ['crawler', 'bat', 'archer', 'warlock', 'guardian'];

export type KindStats = {
  hp: number;
  dmg: number;
  /** Units per second. */
  speed: number;
  radius: number;
  xp: number;
  gold: number;
  attack: 'melee' | 'shot' | 'blast' | 'boss';
  /** How far past touching a blow reaches; for the others, how far they shoot. */
  reach: number;
  /** Ranged kinds like to stand this far off. */
  keep: number;
  cooldownMs: number;
  /** The time a monster shows what it is about to do, so it can be dodged. */
  windupMs: number;
  /** Sees a player this close, if nothing is in the way. */
  aggro: number;
  shotSpeed: number;
};

export const KINDS: Record<MonsterKind, KindStats> = {
  crawler: { hp: 34, dmg: 7, speed: 62, radius: 13, xp: 8, gold: 4, attack: 'melee', reach: 10, keep: 0, cooldownMs: 1100, windupMs: 320, aggro: 190, shotSpeed: 0 },
  bat: { hp: 16, dmg: 5, speed: 140, radius: 9, xp: 6, gold: 3, attack: 'melee', reach: 8, keep: 0, cooldownMs: 850, windupMs: 200, aggro: 230, shotSpeed: 0 },
  archer: { hp: 24, dmg: 8, speed: 76, radius: 11, xp: 12, gold: 6, attack: 'shot', reach: 300, keep: 190, cooldownMs: 1700, windupMs: 420, aggro: 260, shotSpeed: 250 },
  warlock: { hp: 28, dmg: 12, speed: 68, radius: 12, xp: 16, gold: 8, attack: 'blast', reach: 270, keep: 200, cooldownMs: 3200, windupMs: 500, aggro: 260, shotSpeed: 0 },
  guardian: { hp: 420, dmg: 15, speed: 80, radius: 24, xp: 140, gold: 70, attack: 'boss', reach: 14, keep: 0, cooldownMs: 1300, windupMs: 560, aggro: 300, shotSpeed: 210 },
};

/** A warlock's circle: how big, and how long until it bursts. */
export const BLAST_RADIUS = 46;
export const BLAST_DELAY_MS = 900;
/** The guardian's stamp around itself. */
export const SLAM_RADIUS = 74;
export const SLAM_DELAY_MS = 450;
export const RING_SHOTS = 12;

/** Monsters grow with the floor and with the party, so a full party still has a fight. */
export function hpScale(floor: number, party: number): number {
  return (1 + 0.22 * (Math.max(1, floor) - 1)) * (1 + 0.55 * (Math.max(1, party) - 1));
}

export function dmgScale(floor: number): number {
  return 1 + 0.13 * (Math.max(1, floor) - 1);
}

export function xpFor(kind: MonsterKind, floor: number): number {
  return Math.round(KINDS[kind].xp * (1 + 0.15 * (Math.max(1, floor) - 1)));
}

export type Monster = {
  id: number;
  kind: MonsterKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  max: number;
  awake: boolean;
  /** The profile it hunts. */
  target: number | null;
  /** Ms until it may start another attack. */
  cd: number;
  /** Ms left of the wind-up; 0 when not winding up. */
  wind: number;
  /** Where the wound-up attack goes. */
  aim: Point | null;
  /** Ms until it looks around again. */
  think: number;
  /** Whether it saw its target at the last look. */
  sees: boolean;
  /** Counts the guardian's attacks, for its pattern; the bat's weave. */
  beat: number;
};

/** A player as the monsters see them. */
export type Prey = { id: number; x: number; y: number; alive: boolean; taunt: boolean };

export type MonsterEvent =
  /** A blow landed on `to`. */
  | { e: 'h'; m: number; to: number; d: number }
  /** A shot flies from x, y at angle `a`, `v` units a second. */
  | { e: 's'; m: number; x: number; y: number; a: number; v: number; d: number }
  /** A circle at x, y bursts after `t` ms. */
  | { e: 'b'; m: number; x: number; y: number; r: number; t: number; d: number }
  /** It fell, to the blow of `by`. */
  | { e: 'k'; m: number; by: number };

export function spawnMonsters(level: Level, party: number): Map<number, Monster> {
  const monsters = new Map<number, Monster>();
  const scale = hpScale(level.floor, party);
  for (const spawn of level.spawns) {
    const max = Math.round(KINDS[spawn.kind].hp * scale);
    monsters.set(spawn.id, {
      id: spawn.id,
      kind: spawn.kind,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      hp: max,
      max,
      awake: false,
      target: null,
      cd: 600 + (spawn.id % 5) * 150,
      wind: 0,
      aim: null,
      think: (spawn.id % 4) * 60,
      sees: false,
      beat: spawn.id,
    });
  }
  return monsters;
}

/** Wakes it and the sleepers around it: a pack hunts together. */
export function wake(monsters: Map<number, Monster>, monster: Monster) {
  monster.awake = true;
  for (const other of monsters.values()) {
    if (!other.awake && distance(other, monster) < 150) other.awake = true;
  }
}

/** A player's blow. Returns the monster's fall, if it fell. */
export function hurt(monsters: Map<number, Monster>, id: number, damage: number, by: number): MonsterEvent | null {
  const monster = monsters.get(id);
  if (!monster || monster.hp <= 0) return null;
  if (!monster.awake) wake(monsters, monster);
  if (monster.target === null) monster.target = by;
  monster.hp = Math.max(0, monster.hp - Math.max(0, damage));
  // A fallen monster stays in the map, with no life, for whoever handles the
  // fall (its loot and experience need its kind and where it was).
  return monster.hp > 0 ? null : { e: 'k', m: id, by };
}

const ACCELERATION = 900;
const THINK_MS = 250;

/**
 * One step of the hunt, on the host: waking, choosing whom to chase, moving
 * there round the walls (`field` points the way to the nearest player), and
 * attacks, which come out as events for every page.
 */
export function stepMonsters(
  level: Level,
  monsters: Map<number, Monster>,
  prey: readonly Prey[],
  field: Uint16Array | null,
  dtMs: number,
): MonsterEvent[] {
  const events: MonsterEvent[] = [];
  const alive = prey.filter((p) => p.alive);
  const dt = dtMs / 1000;
  const damage = (kind: MonsterKind) => Math.round(KINDS[kind].dmg * dmgScale(level.floor));

  for (const monster of monsters.values()) {
    const kind = KINDS[monster.kind];
    monster.think -= dtMs;
    monster.cd = Math.max(0, monster.cd - dtMs);

    if (!monster.awake) {
      if (monster.think > 0) continue;
      monster.think = THINK_MS;
      const seen = alive.find((p) => distance(p, monster) < kind.aggro && lineOfSight(level, monster, p));
      if (seen) {
        wake(monsters, monster);
        monster.target = seen.id;
      }
      continue;
    }

    if (monster.think <= 0) {
      monster.think = THINK_MS;
      const taunting = alive.filter((p) => p.taunt && distance(p, monster) < 240);
      const pool = taunting.length > 0 ? taunting : alive;
      let best: Prey | null = null;
      for (const p of pool) if (!best || distance(p, monster) < distance(best, monster)) best = p;
      monster.target = best?.id ?? null;
      monster.sees = best ? lineOfSight(level, monster, best) : false;
    }

    const target = alive.find((p) => p.id === monster.target) ?? null;
    let want = { x: 0, y: 0 };

    if (target) {
      const gap = distance(monster, target);
      const toward = gap > 0 ? { x: (target.x - monster.x) / gap, y: (target.y - monster.y) / gap } : { x: 0, y: 0 };
      const path = () => {
        if (monster.sees) return toward;
        const next = field ? downhill(level, field, monster) : null;
        if (!next) return toward;
        const d = distance(monster, next) || 1;
        return { x: (next.x - monster.x) / d, y: (next.y - monster.y) / d };
      };
      const touch = kind.radius + 11;

      if (kind.attack === 'shot' || kind.attack === 'blast') {
        if (!monster.sees || gap > kind.reach) want = path();
        else if (gap < kind.keep * 0.7) want = { x: -toward.x, y: -toward.y };
        else {
          const side = monster.id % 2 === 0 ? 1 : -1;
          want = { x: -toward.y * side * 0.35, y: toward.x * side * 0.35 };
        }
      } else if (gap > touch + kind.reach * 0.5) {
        want = path();
      }

      if (monster.kind === 'bat') {
        monster.beat += dtMs;
        const weave = Math.sin(monster.beat / 160) * 0.8;
        want = { x: want.x - toward.y * weave, y: want.y + toward.x * weave };
      }

      // Attacks: a wind-up first, standing still, then the blow.
      if (monster.wind > 0) {
        want = { x: 0, y: 0 };
        monster.wind -= dtMs;
        if (monster.wind <= 0) {
          monster.wind = 0;
          monster.cd = kind.cooldownMs;
          release(monster, target, gap, touch, damage(monster.kind), events);
        }
      } else if (monster.cd <= 0) {
        const inReach =
          kind.attack === 'melee'
            ? gap <= touch + kind.reach
            : kind.attack === 'boss'
              ? monster.sees && gap <= 320
              : monster.sees && gap <= kind.reach;
        if (inReach) {
          monster.wind = kind.windupMs;
          monster.aim = { x: target.x, y: target.y };
          if (kind.attack === 'boss' && gap <= touch + kind.reach + 30 && monster.beat % 3 !== 2) {
            // The stamp shows its circle for the whole wind-up.
            events.push({ e: 'b', m: monster.id, x: Math.round(monster.x), y: Math.round(monster.y), r: SLAM_RADIUS, t: kind.windupMs + SLAM_DELAY_MS - 200, d: damage(monster.kind) });
          }
        }
      }
    }

    // Speed follows the wish; walls and the others push back.
    const speed = kind.speed * (monster.wind > 0 ? 0 : 1);
    monster.vx = approach(monster.vx, want.x * speed, ACCELERATION * dt);
    monster.vy = approach(monster.vy, want.y * speed, ACCELERATION * dt);
    const moved = move(level, monster, kind.radius, dt);
    monster.x = moved.x;
    monster.y = moved.y;
    monster.vx = moved.vx;
    monster.vy = moved.vy;
  }

  separate(level, monsters);
  return events;
}

function release(monster: Monster, target: Prey, gap: number, touch: number, damage: number, events: MonsterEvent[]) {
  const kind = KINDS[monster.kind];
  const aim = monster.aim ?? target;
  const angle = Math.atan2(aim.y - monster.y, aim.x - monster.x);
  const x = Math.round(monster.x);
  const y = Math.round(monster.y);

  switch (kind.attack) {
    case 'melee':
      if (gap <= touch + kind.reach + 12) events.push({ e: 'h', m: monster.id, to: target.id, d: damage });
      break;
    case 'shot':
      events.push({ e: 's', m: monster.id, x, y, a: round3(angle), v: kind.shotSpeed, d: damage });
      break;
    case 'blast':
      events.push({ e: 'b', m: monster.id, x: Math.round(aim.x), y: Math.round(aim.y), r: BLAST_RADIUS, t: BLAST_DELAY_MS, d: damage });
      break;
    case 'boss': {
      const step = monster.beat % 3;
      monster.beat += 1;
      if (step === 2) {
        for (let i = 0; i < RING_SHOTS; i++) {
          events.push({ e: 's', m: monster.id, x, y, a: round3(angle + (i * Math.PI * 2) / RING_SHOTS), v: kind.shotSpeed, d: Math.round(damage * 0.7) });
        }
      } else if (gap > touch + kind.reach + 30) {
        for (const spread of [-0.22, 0, 0.22]) {
          events.push({ e: 's', m: monster.id, x, y, a: round3(angle + spread), v: kind.shotSpeed * 1.2, d: Math.round(damage * 0.8) });
        }
      }
      // Close by, the stamp went out with the wind-up's start.
      break;
    }
  }
  monster.aim = null;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Awake monsters do not stand inside each other. */
function separate(level: Level, monsters: Map<number, Monster>) {
  const awake = [...monsters.values()].filter((m) => m.awake);
  for (let i = 0; i < awake.length; i++) {
    for (let j = i + 1; j < awake.length; j++) {
      const a = awake[i];
      const b = awake[j];
      const reach = KINDS[a.kind].radius + KINDS[b.kind].radius;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= reach || d === 0) continue;
      const push = (reach - d) / 2;
      a.x -= (dx / d) * push;
      a.y -= (dy / d) * push;
      b.x += (dx / d) * push;
      b.y += (dy / d) * push;
    }
  }
  for (const m of awake) {
    const out = collide(level, m, KINDS[m.kind].radius);
    m.x = out.x;
    m.y = out.y;
  }
}
