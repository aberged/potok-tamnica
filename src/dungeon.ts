// The places: the camp, drawn by hand, and the floors, made from a seed so
// that every page builds the same rooms, corridors and monsters from the
// number the host sends. Positions are in world units; a tile is TILE of them.

import { clamp, type Body, type Point } from './geometry';
import type { MonsterKind } from './monsters';
import { between, hash, mulberry32, weighted } from './rng';

export const TILE = 32;

export const WALL = 0;
export const FLOOR = 1;
/** The way down, on a floor: open once its guardian (if any) is dead. */
export const STAIRS = 2;
/** The way down from the camp. */
export const PORTAL = 3;
/** The way back up to the camp, where a floor begins. */
export const UP = 4;
export const ANVIL = 5;
export const STATUE = 6;
export const BRAZIER = 7;

export const FLOOR_W = 60;
export const FLOOR_H = 44;
/** Every fifth floor has a guardian by the stairs. */
export const BOSS_EVERY = 5;

export type Rect = { x: number; y: number; w: number; h: number };
export type Spawn = { id: number; kind: MonsterKind; x: number; y: number };

export type Level = {
  kind: 'camp' | 'floor';
  /** 0 for the camp. */
  floor: number;
  w: number;
  h: number;
  tiles: Uint8Array;
  rooms: Rect[];
  /** Where players come in. */
  start: Point;
  /** The way down (portal or stairs), in tiles. */
  exit: Rect | null;
  /** The way back up, in tiles. */
  up: Rect | null;
  /** The smith's anvil and the heroes' statue, in the camp. */
  smith: Rect | null;
  statue: Rect | null;
  spawns: Spawn[];
  /** This floor has a guardian, and its stairs open when it falls. */
  boss: boolean;
};

export function isSolid(tile: number): boolean {
  return tile === WALL || tile === ANVIL || tile === STATUE || tile === BRAZIER;
}

export function tileAt(level: Level, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= level.w || ty >= level.h) return WALL;
  return level.tiles[ty * level.w + tx];
}

export function solidAt(level: Level, x: number, y: number): boolean {
  return isSolid(tileAt(level, Math.floor(x / TILE), Math.floor(y / TILE)));
}

/** The middle of a rectangle of tiles, in world units. */
export function centerOf(rect: Rect): Point {
  return { x: (rect.x + rect.w / 2) * TILE, y: (rect.y + rect.h / 2) * TILE };
}

/** Whether `p` stands on the rectangle of tiles, give or take `pad` units. */
export function onRect(rect: Rect | null, p: Point, pad = 8): boolean {
  if (!rect) return false;
  return (
    p.x >= rect.x * TILE - pad &&
    p.x <= (rect.x + rect.w) * TILE + pad &&
    p.y >= rect.y * TILE - pad &&
    p.y <= (rect.y + rect.h) * TILE + pad
  );
}

// --- The camp

const CAMP = [
  '############################',
  '#..........................#',
  '#..B....................B..#',
  '#...........####...........#',
  '#...........#PP#...........#',
  '#...........#PP#...........#',
  '#...........#..#...........#',
  '#..........................#',
  '#..........................#',
  '#....AA..............HH....#',
  '#....AA..............HH....#',
  '#..........................#',
  '#..B....................B..#',
  '#..........................#',
  '############################',
];

const CAMP_TILES: Record<string, number> = { '#': WALL, '.': FLOOR, P: PORTAL, A: ANVIL, H: STATUE, B: BRAZIER };

function rectOf(rows: readonly string[], char: string): Rect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -1;
  let y1 = -1;
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== char) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  });
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function campLevel(): Level {
  const h = CAMP.length;
  const w = CAMP[0].length;
  const tiles = new Uint8Array(w * h);
  CAMP.forEach((row, y) => {
    for (let x = 0; x < w; x++) tiles[y * w + x] = CAMP_TILES[row[x]] ?? WALL;
  });

  return {
    kind: 'camp',
    floor: 0,
    w,
    h,
    tiles,
    rooms: [{ x: 1, y: 1, w: w - 2, h: h - 2 }],
    start: { x: 14 * TILE, y: 8.5 * TILE },
    exit: rectOf(CAMP, 'P'),
    up: null,
    smith: rectOf(CAMP, 'A'),
    statue: rectOf(CAMP, 'H'),
    spawns: [],
    boss: false,
  };
}

// --- The floors

function overlaps(a: Rect, b: Rect, margin: number): boolean {
  return (
    a.x - margin < b.x + b.w &&
    b.x - margin < a.x + a.w &&
    a.y - margin < b.y + b.h &&
    b.y - margin < a.y + a.h
  );
}

function roomCenter(room: Rect): { x: number; y: number } {
  return { x: Math.floor(room.x + room.w / 2), y: Math.floor(room.y + room.h / 2) };
}

/** Which monsters a floor sends, by how deep it is. */
function kindsFor(floor: number): (readonly [MonsterKind, number])[] {
  const kinds: (readonly [MonsterKind, number])[] = [['crawler', 5]];
  if (floor >= 1) kinds.push(['bat', 3]);
  if (floor >= 2) kinds.push(['archer', 2 + Math.min(2, floor / 4)]);
  if (floor >= 3) kinds.push(['warlock', 1 + Math.min(2, floor / 5)]);
  return kinds;
}

export function floorLevel(seed: number, floor: number): Level {
  const random = mulberry32(hash('floor', seed, floor));
  const w = FLOOR_W;
  const h = FLOOR_H;
  const tiles = new Uint8Array(w * h);
  const set = (x: number, y: number, tile: number) => {
    if (x > 0 && y > 0 && x < w - 1 && y < h - 1) tiles[y * w + x] = tile;
  };

  const rooms: Rect[] = [];
  const target = 8 + Math.min(4, Math.floor(floor / 4));
  for (let tries = 0; tries < 500 && rooms.length < target; tries++) {
    const rw = between(random, 6, 12);
    const rh = between(random, 5, 9);
    const room = { x: between(random, 2, w - rw - 2), y: between(random, 2, h - rh - 2), w: rw, h: rh };
    if (rooms.some((other) => overlaps(other, room, 3))) continue;
    rooms.push(room);
  }

  for (const room of rooms) {
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) set(x, y, FLOOR);
  }

  // Corridors two tiles wide, along a tree joining every room (so all are
  // reached), and a couple more so the way is not always the only one.
  const corridor = (a: Rect, b: Rect) => {
    const from = roomCenter(a);
    const to = roomCenter(b);
    const across = random() < 0.5;
    const corner = across ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
    for (const [p, q] of [[from, corner], [corner, to]] as const) {
      const dx = Math.sign(q.x - p.x);
      const dy = Math.sign(q.y - p.y);
      let x = p.x;
      let y = p.y;
      for (;;) {
        set(x, y, FLOOR);
        set(x + 1, y, FLOOR);
        set(x, y + 1, FLOOR);
        set(x + 1, y + 1, FLOOR);
        if (x === q.x && y === q.y) break;
        x += dx;
        y += dy;
      }
    }
  };

  const gap = (a: Rect, b: Rect) => {
    const p = roomCenter(a);
    const q = roomCenter(b);
    return Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
  };

  const joined = new Set<number>([0]);
  const edges: [number, number][] = [];
  while (joined.size < rooms.length) {
    let best: [number, number] | null = null;
    let bestGap = Infinity;
    for (const i of joined) {
      for (let j = 0; j < rooms.length; j++) {
        if (joined.has(j)) continue;
        const d = gap(rooms[i], rooms[j]);
        if (d < bestGap) [best, bestGap] = [[i, j], d];
      }
    }
    if (!best) break;
    joined.add(best[1]);
    edges.push(best);
  }
  for (let extra = 0; extra < 2 && rooms.length > 3; extra++) {
    const i = between(random, 0, rooms.length - 1);
    const others = rooms
      .map((room, j) => ({ j, d: gap(rooms[i], room) }))
      .filter(({ j }) => j !== i && !edges.some(([a, b]) => (a === i && b === j) || (a === j && b === i)))
      .sort((a, b) => a.d - b.d);
    if (others[0]) edges.push([i, others[0].j]);
  }
  for (const [a, b] of edges) corridor(rooms[a], rooms[b]);

  // The way down is in the room furthest from the way in, as walked.
  const startRoom = 0;
  const level: Level = {
    kind: 'floor',
    floor,
    w,
    h,
    tiles,
    rooms,
    start: { x: 0, y: 0 },
    exit: null,
    up: null,
    smith: null,
    statue: null,
    spawns: [],
    boss: floor % BOSS_EVERY === 0,
  };
  const startCenter = roomCenter(rooms[startRoom]);
  const field = flowField(level, [{ x: (startCenter.x + 0.5) * TILE, y: (startCenter.y + 0.5) * TILE }]);
  let farRoom = startRoom;
  let farDistance = -1;
  rooms.forEach((room, index) => {
    const c = roomCenter(room);
    const d = field[c.y * w + c.x];
    if (index !== startRoom && d !== UNREACHED && d > farDistance) [farRoom, farDistance] = [index, d];
  });

  const up = { x: startCenter.x - 1, y: startCenter.y - 1, w: 2, h: 2 };
  const farCenter = roomCenter(rooms[farRoom]);
  const exit = { x: farCenter.x - 1, y: farCenter.y - 1, w: 2, h: 2 };
  for (let y = 0; y < 2; y++) {
    for (let x = 0; x < 2; x++) {
      set(up.x + x, up.y + y, UP);
      set(exit.x + x, exit.y + y, STAIRS);
    }
  }
  level.up = up;
  level.exit = exit;
  level.start = { x: (up.x + 1) * TILE, y: (up.y + 3.2) * TILE };
  if (solidAt(level, level.start.x, level.start.y)) level.start = centerOf(up);

  // Monsters in every room but the first, more of them deeper down.
  const kinds = kindsFor(floor);
  const density = Math.min(1.7, 0.75 + 0.07 * floor);
  const spawns: Spawn[] = [];
  const free = (x: number, y: number) =>
    tileAt(level, Math.floor(x / TILE), Math.floor(y / TILE)) === FLOOR &&
    spawns.every((other) => Math.hypot(other.x - x, other.y - y) > TILE * 1.3);
  const place = (room: Rect, kind: MonsterKind, near?: Point) => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const x = near
        ? near.x + (random() - 0.5) * TILE * 4
        : (between(random, room.x + 1, room.x + room.w - 2) + 0.5) * TILE;
      const y = near
        ? near.y + (random() - 0.5) * TILE * 4
        : (between(random, room.y + 1, room.y + room.h - 2) + 0.5) * TILE;
      if (!free(x, y)) continue;
      spawns.push({ id: spawns.length, kind, x: Math.round(x), y: Math.round(y) });
      return;
    }
  };

  rooms.forEach((room, index) => {
    if (index === startRoom) return;
    if (level.boss && index === farRoom) {
      const c = centerOf(exit);
      spawns.push({ id: spawns.length, kind: 'guardian', x: Math.round(c.x), y: Math.round(c.y - TILE * 2) });
      for (let minion = 0; minion < 2; minion++) place(room, weighted(random, kinds), c);
      return;
    }
    const count = clamp(Math.round(((room.w * room.h) / 20) * density), 1, 6);
    for (let n = 0; n < count; n++) place(room, weighted(random, kinds));
  });
  level.spawns = spawns;

  return level;
}

// --- Moving and seeing

/** Out of the walls, without the part of the speed that went into them. */
export function collide(level: Level, body: Body, r: number): Body {
  let { x, y, vx, vy } = body;
  for (let pass = 0; pass < 2; pass++) {
    const tx0 = Math.floor((x - r) / TILE);
    const tx1 = Math.floor((x + r) / TILE);
    const ty0 = Math.floor((y - r) / TILE);
    const ty1 = Math.floor((y + r) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!isSolid(tileAt(level, tx, ty))) continue;
        const left = tx * TILE;
        const top = ty * TILE;
        const cx = clamp(x, left, left + TILE);
        const cy = clamp(y, top, top + TILE);
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d >= r) continue;

        let nx: number;
        let ny: number;
        if (d === 0) {
          // The middle went into the wall: out the nearest side.
          const sides = [
            { n: [-1, 0], gap: x - left },
            { n: [1, 0], gap: left + TILE - x },
            { n: [0, -1], gap: y - top },
            { n: [0, 1], gap: top + TILE - y },
          ].sort((a, b) => a.gap - b.gap);
          [nx, ny] = sides[0].n;
          x += nx * (sides[0].gap + r);
          y += ny * (sides[0].gap + r);
        } else {
          nx = dx / d;
          ny = dy / d;
          x = cx + nx * r;
          y = cy + ny * r;
        }
        const into = vx * nx + vy * ny;
        if (into < 0) {
          vx -= into * nx;
          vy -= into * ny;
        }
      }
    }
  }
  return { x, y, vx, vy };
}

/** `dt` seconds of a body going at its speed, walls in the way. */
export function move(level: Level, body: Body, r: number, dt: number): Body {
  return collide(level, { ...body, x: body.x + body.vx * dt, y: body.y + body.vy * dt }, r);
}

/** Nothing solid on the straight line between two points. */
export function lineOfSight(level: Level, a: Point, b: Point): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.ceil(length / (TILE / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (solidAt(level, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
  }
  return true;
}

export const UNREACHED = 0xffff;

/** How many steps every open tile is from the nearest of `sources`, walking. */
export function flowField(level: Level, sources: readonly Point[]): Uint16Array {
  const { w, h } = level;
  const field = new Uint16Array(w * h).fill(UNREACHED);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (const source of sources) {
    const tx = Math.floor(source.x / TILE);
    const ty = Math.floor(source.y / TILE);
    if (isSolid(tileAt(level, tx, ty))) continue;
    const index = ty * w + tx;
    if (field[index] === 0) continue;
    field[index] = 0;
    queue[tail++] = index;
  }
  while (head < tail) {
    const index = queue[head++];
    const x = index % w;
    const y = (index - x) / w;
    const next = field[index] + 1;
    for (const [dx, dy] of NEIGHBOURS4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (field[n] !== UNREACHED || isSolid(level.tiles[n])) continue;
      field[n] = next;
      queue[tail++] = n;
    }
  }
  return field;
}

const NEIGHBOURS4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const NEIGHBOURS8 = [
  ...NEIGHBOURS4,
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** The middle of the next tile toward the nearest source, or null where there is no way. */
export function downhill(level: Level, field: Uint16Array, p: Point): Point | null {
  const tx = Math.floor(p.x / TILE);
  const ty = Math.floor(p.y / TILE);
  const here = field[ty * level.w + tx] ?? UNREACHED;
  let best: Point | null = null;
  let bestValue = here;
  for (const [dx, dy] of NEIGHBOURS8) {
    const nx = tx + dx;
    const ny = ty + dy;
    if (nx < 0 || ny < 0 || nx >= level.w || ny >= level.h) continue;
    // Not round a corner: both sides of a diagonal step must be open.
    if (dx !== 0 && dy !== 0 && (isSolid(tileAt(level, tx + dx, ty)) || isSolid(tileAt(level, tx, ty + dy)))) continue;
    const value = field[ny * level.w + nx];
    if (value < bestValue) [best, bestValue] = [{ x: (nx + 0.5) * TILE, y: (ny + 0.5) * TILE }, value];
  }
  return best;
}

/** Where the `index`-th player comes in: around the start, on open floor. */
export function spawnPoint(level: Level, index: number): Point {
  if (index === 0) return { ...level.start };
  const turn = index * 2.399963; // the golden angle: spread out, never on top of each other
  const reach = TILE * (0.9 + 0.35 * Math.sqrt(index));
  for (let shrink = 1; shrink > 0; shrink -= 0.25) {
    const p = { x: level.start.x + Math.cos(turn) * reach * shrink, y: level.start.y + Math.sin(turn) * reach * shrink };
    // On plain floor: never on a way out, or the party would leave as it came.
    const clear = [-12, 12].every((ox) =>
      [-12, 12].every((oy) => tileAt(level, Math.floor((p.x + ox) / TILE), Math.floor((p.y + oy) / TILE)) === FLOOR),
    );
    if (clear) return p;
  }
  return { ...level.start };
}
