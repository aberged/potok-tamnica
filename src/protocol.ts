// What goes through the live room, and how a page reads what others sent.
// Potok vouches for the sender; `data` is whatever the other page put in,
// so every number is checked and cut to size before anything uses it.

import { COUNT_NONE, MAX_FLOOR, type CountFor, type Game, type Phase } from './game';
import { CLASS_IDS, MAX_LEVEL, type ClassId } from './hero';
import type { Monster, MonsterEvent } from './monsters';

/** Which page of a profile sent it: a random id, and when that page came in. */
export type PageMark = { p: string; a: number };

/** A page that came in later wins; on the same moment, the larger id. */
export function newer(a: PageMark, b: PageMark): boolean {
  return a.a !== b.a ? a.a > b.a : a.p > b.p;
}

/** What a player did since their last message. */
export type PlayerEvent =
  /** Hit monster `id` for `damage` (the host takes it off). */
  | ['h', number, number]
  /** Shot: 0 an arrow, 1 a fire bolt, from x, y at angle ×1000. */
  | ['s', 0 | 1, number, number, number]
  /** A swing toward angle ×1000. */
  | ['w', number]
  /** Mending: everyone within `radius` gets back `share` hundredths of their most life. */
  | ['x', number, number]
  /** Picked profile `id` up off the floor. */
  | ['r', number];

/** A player: where, how they are, and what they did. Ten a second while moving. */
export type PlayerMsg = PageMark & {
  t: 'p';
  r: string;
  f: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Facing, radians ×100. */
  o: number;
  hp: number;
  mh: number;
  c: ClassId;
  l: number;
  /** 0 standing, 1 fallen. */
  s: 0 | 1;
  /** 1 while the warrior's shield is up. */
  sk: 0 | 1;
  cp: number;
  ev: PlayerEvent[];
};

/** A monster in a snapshot: id, x, y, life, and flags (1 awake, 2 winding up). */
export type MonsterRow = [number, number, number, number, number];

export type MonsterEventRow =
  | ['h', number, number, number]
  | ['s', number, number, number, number, number, number]
  | ['b', number, number, number, number, number, number]
  | ['k', number, number];

/** The host's monsters, ten a second: the awake ones, who fell, and what they did. */
export type SnapMsg = PageMark & {
  t: 'm';
  r: string;
  f: number;
  /** The fallen, as a bit set in hex: bit `id` of the floor's spawns. */
  dd: string;
  ms: MonsterRow[];
  ev: MonsterEventRow[];
};

/** The host's game, at every change and once a second. Times are what is left, as clocks differ. */
export type GameMsg = PageMark & {
  t: 'g';
  ph: Phase;
  r: string;
  f: number;
  sd: number;
  n: number;
  c: number;
  cf: CountFor;
  lf: number;
  bd: 0 | 1;
  st: number;
};

export type Message = PlayerMsg | SnapMsg | GameMsg;

/** Events per message at most, and monsters per snapshot: far under the room's 4 KB. */
export const MAX_EVENTS = 24;
export const MAX_MONSTER_ROWS = 110;
export const MAX_SPAWNS = 256;
const MAX_COORD = 10_000;
const MAX_SPEED = 2_000;
const MAX_HP = 1_000_000;

// --- Writing

export function gameMessage(mark: PageMark, game: Game): GameMsg {
  return {
    t: 'g',
    p: mark.p,
    a: mark.a,
    ph: game.phase,
    r: game.run,
    f: game.floor,
    sd: game.seed,
    n: game.party,
    c: Math.round(game.count),
    cf: game.countFor,
    lf: Math.round(game.left),
    bd: game.bossDown ? 1 : 0,
    st: game.start,
  };
}

export function gameOf(message: GameMsg): Game {
  return {
    phase: message.ph,
    run: message.r,
    floor: message.f,
    seed: message.sd,
    party: message.n,
    count: message.c,
    countFor: message.cf,
    left: message.lf,
    bossDown: message.bd === 1,
    start: message.st,
  };
}

/** The fallen as a hex bit set. */
export function deadSet(dead: Iterable<number>): string {
  const bits: number[] = [];
  for (const id of dead) {
    if (!Number.isInteger(id) || id < 0 || id >= MAX_SPAWNS) continue;
    const nibble = id >> 2;
    while (bits.length <= nibble) bits.push(0);
    bits[nibble] |= 1 << (id & 3);
  }
  return bits.map((nibble) => nibble.toString(16)).join('');
}

export function readDeadSet(text: string): Set<number> {
  const dead = new Set<number>();
  for (let i = 0; i < text.length && i < MAX_SPAWNS / 4; i++) {
    const nibble = parseInt(text[i], 16);
    if (Number.isNaN(nibble)) continue;
    for (let bit = 0; bit < 4; bit++) if (nibble & (1 << bit)) dead.add(i * 4 + bit);
  }
  return dead;
}

export function monsterRow(monster: Monster): MonsterRow {
  return [
    monster.id,
    Math.round(monster.x),
    Math.round(monster.y),
    Math.round(monster.hp),
    (monster.awake ? 1 : 0) | (monster.wind > 0 ? 2 : 0),
  ];
}

export function eventRow(event: MonsterEvent): MonsterEventRow {
  switch (event.e) {
    case 'h':
      return ['h', event.m, event.to, event.d];
    case 's':
      return ['s', event.m, event.x, event.y, Math.round(event.a * 1000), event.v, event.d];
    case 'b':
      return ['b', event.m, event.x, event.y, event.r, event.t, event.d];
    case 'k':
      return ['k', event.m, event.by];
  }
}

export function eventOf(row: MonsterEventRow): MonsterEvent {
  switch (row[0]) {
    case 'h':
      return { e: 'h', m: row[1], to: row[2], d: row[3] };
    case 's':
      return { e: 's', m: row[1], x: row[2], y: row[3], a: row[4] / 1000, v: row[5], d: row[6] };
    case 'b':
      return { e: 'b', m: row[1], x: row[2], y: row[3], r: row[4], t: row[5], d: row[6] };
    case 'k':
      return { e: 'k', m: row[1], by: row[2] };
  }
}

// --- Reading

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function whole(value: unknown, low: number, high: number): number | null {
  return finite(value) ? Math.round(clamp(value, low, high)) : null;
}

function profileId(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function shortText(value: unknown, max = 40): value is string {
  return typeof value === 'string' && value.length <= max;
}

function readPlayerEvent(value: unknown): PlayerEvent | null {
  if (!Array.isArray(value)) return null;
  switch (value[0]) {
    case 'h': {
      const id = whole(value[1], 0, MAX_SPAWNS - 1);
      const damage = whole(value[2], 0, 100_000);
      return id === null || damage === null ? null : ['h', id, damage];
    }
    case 's': {
      const kind = value[1] === 1 ? 1 : value[1] === 0 ? 0 : null;
      const x = whole(value[2], 0, MAX_COORD);
      const y = whole(value[3], 0, MAX_COORD);
      const angle = whole(value[4], -7000, 7000);
      return kind === null || x === null || y === null || angle === null ? null : ['s', kind, x, y, angle];
    }
    case 'w': {
      const angle = whole(value[1], -7000, 7000);
      return angle === null ? null : ['w', angle];
    }
    case 'x': {
      const share = whole(value[1], 0, 100);
      const radius = whole(value[2], 0, 400);
      return share === null || radius === null ? null : ['x', share, radius];
    }
    case 'r':
      return profileId(value[1]) ? ['r', value[1]] : null;
    default:
      return null;
  }
}

function readMonsterEvent(value: unknown): MonsterEventRow | null {
  if (!Array.isArray(value)) return null;
  const m = whole(value[1], 0, MAX_SPAWNS - 1);
  if (m === null) return null;
  switch (value[0]) {
    case 'h': {
      const damage = whole(value[3], 0, 100_000);
      return profileId(value[2]) && damage !== null ? ['h', m, value[2], damage] : null;
    }
    case 's': {
      const x = whole(value[2], 0, MAX_COORD);
      const y = whole(value[3], 0, MAX_COORD);
      const a = whole(value[4], -7000, 7000);
      const v = whole(value[5], 0, MAX_SPEED);
      const d = whole(value[6], 0, 100_000);
      if (x === null || y === null || a === null || v === null || d === null) return null;
      return ['s', m, x, y, a, v, d];
    }
    case 'b': {
      const x = whole(value[2], 0, MAX_COORD);
      const y = whole(value[3], 0, MAX_COORD);
      const r = whole(value[4], 0, 400);
      const t = whole(value[5], 0, 5_000);
      const d = whole(value[6], 0, 100_000);
      if (x === null || y === null || r === null || t === null || d === null) return null;
      return ['b', m, x, y, r, t, d];
    }
    case 'k':
      return profileId(value[2]) ? ['k', m, value[2]] : null;
    default:
      return null;
  }
}

function readMonsterRow(value: unknown): MonsterRow | null {
  if (!Array.isArray(value) || value.length !== 5) return null;
  const id = whole(value[0], 0, MAX_SPAWNS - 1);
  const x = whole(value[1], 0, MAX_COORD);
  const y = whole(value[2], 0, MAX_COORD);
  const hp = whole(value[3], 0, MAX_HP);
  const flags = whole(value[4], 0, 3);
  if (id === null || x === null || y === null || hp === null || flags === null) return null;
  return [id, x, y, hp, flags];
}

function list<T>(value: unknown, read: (item: unknown) => T | null, max: number): T[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) return null;
  const out: T[] = [];
  for (const item of value) {
    const read1 = read(item);
    if (read1 !== null) out.push(read1);
  }
  return out;
}

/** Whatever another page sent, as one of ours or null. */
export function readMessage(data: unknown): Message | null {
  if (typeof data !== 'object' || data === null) return null;
  const message = data as Record<string, unknown>;
  if (typeof message.p !== 'string' || message.p.length === 0 || message.p.length > 40) return null;
  if (!finite(message.a)) return null;
  const mark = { p: message.p, a: message.a };
  if (!shortText(message.r)) return null;
  const f = whole(message.f, 0, MAX_FLOOR);
  if (f === null) return null;

  if (message.t === 'p') {
    const x = whole(message.x, 0, MAX_COORD);
    const y = whole(message.y, 0, MAX_COORD);
    const vx = whole(message.vx, -MAX_SPEED, MAX_SPEED);
    const vy = whole(message.vy, -MAX_SPEED, MAX_SPEED);
    const o = whole(message.o, -700, 700);
    const mh = whole(message.mh, 1, MAX_HP);
    const hp = mh === null ? null : whole(message.hp, 0, mh);
    const l = whole(message.l, 1, MAX_LEVEL);
    const cp = whole(message.cp, 1, MAX_FLOOR);
    if ([x, y, vx, vy, o, mh, hp, l, cp].some((n) => n === null)) return null;
    if (!CLASS_IDS.includes(message.c as ClassId)) return null;
    const ev = list(message.ev, readPlayerEvent, MAX_EVENTS);
    if (!ev) return null;
    return {
      t: 'p',
      ...mark,
      r: message.r,
      f,
      x: x!,
      y: y!,
      vx: vx!,
      vy: vy!,
      o: o!,
      hp: hp!,
      mh: mh!,
      c: message.c as ClassId,
      l: l!,
      s: message.s === 1 ? 1 : 0,
      sk: message.sk === 1 ? 1 : 0,
      cp: cp!,
      ev,
    };
  }

  if (message.t === 'm') {
    if (typeof message.dd !== 'string' || message.dd.length > MAX_SPAWNS / 4 || !/^[0-9a-f]*$/.test(message.dd)) return null;
    const ms = list(message.ms, readMonsterRow, MAX_MONSTER_ROWS);
    const ev = list(message.ev, readMonsterEvent, MAX_EVENTS * 2);
    if (!ms || !ev) return null;
    return { t: 'm', ...mark, r: message.r, f, dd: message.dd, ms, ev };
  }

  if (message.t === 'g') {
    const { ph } = message;
    if (ph !== 'camp' && ph !== 'floor' && ph !== 'wipe') return null;
    const sd = whole(message.sd, 0, 0xffffffff);
    const n = whole(message.n, 1, 64);
    const c = whole(message.c, 0, 10_000);
    const lf = whole(message.lf, 0, 10_000);
    const st = whole(message.st, 0, MAX_FLOOR);
    const cf = whole(message.cf, 0, 3);
    if ([sd, n, c, lf, st, cf].some((v) => v === null)) return null;
    return {
      t: 'g',
      ...mark,
      ph,
      r: message.r,
      f,
      sd: sd!,
      n: n!,
      c: c!,
      cf: (cf ?? COUNT_NONE) as CountFor,
      lf: lf!,
      bd: message.bd === 1 ? 1 : 0,
      st: st!,
    };
  }

  return null;
}
