// Blows and shots: who a swing reaches, where a shot flies, what armour
// takes off. Pure functions over positions, the same on every page.

import { isSolid, tileAt, TILE, type Level } from './dungeon';
import { angleBetween, type Point } from './geometry';
import { KINDS, type MonsterKind } from './monsters';

/** A monster as a blow sees it. */
export type Target = Point & { id: number; kind: MonsterKind };

/** The monsters a swing from `origin` toward `angle` reaches. */
export function swingHits(origin: Point, angle: number, reach: number, arc: number, targets: Iterable<Target>): number[] {
  const hit: number[] = [];
  for (const target of targets) {
    const r = KINDS[target.kind].radius;
    const d = Math.hypot(target.x - origin.x, target.y - origin.y);
    if (d > reach + r) continue;
    // Right on top counts whatever the angle; further out, within the arc.
    const toward = Math.atan2(target.y - origin.y, target.x - origin.x);
    const slack = Math.atan2(r, Math.max(d, 1));
    if (d < r + 4 || Math.abs(angleBetween(angle, toward)) <= arc / 2 + slack) hit.push(target.id);
  }
  return hit;
}

/** The monsters within `r` of a point (edges count). */
export function circleHits(center: Point, r: number, targets: Iterable<Target>): number[] {
  const hit: number[] = [];
  for (const target of targets) {
    if (Math.hypot(target.x - center.x, target.y - center.y) <= r + KINDS[target.kind].radius) hit.push(target.id);
  }
  return hit;
}

export type ShotKind = 'arrow' | 'fire' | 'bone';

export type Shot = Point & {
  vx: number;
  vy: number;
  kind: ShotKind;
  /** Ms it still flies. */
  left: number;
  damage: number;
  /** Whose: this page's own player (it counts its hits), a monster's (it may hurt this page's player), or only to be drawn. */
  owner: 'mine' | 'monster' | 'shown';
  /** A fire bolt burns around where it lands. */
  splash: number;
  /** Monsters it already went through (none: a shot stops at the first). */
  done: boolean;
};

export function shot(
  from: Point,
  angle: number,
  speed: number,
  range: number,
  kind: ShotKind,
  owner: Shot['owner'],
  damage: number,
  splash = 0,
): Shot {
  return {
    x: from.x,
    y: from.y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    kind,
    left: (range / Math.max(speed, 1)) * 1000,
    damage,
    owner,
    splash,
    done: false,
  };
}

/** One step of a shot. False once it hit a wall or flew its distance. */
export function stepShot(level: Level, s: Shot, dtMs: number): boolean {
  if (s.done) return false;
  s.left -= dtMs;
  s.x += (s.vx * dtMs) / 1000;
  s.y += (s.vy * dtMs) / 1000;
  if (s.left <= 0 || isSolid(tileAt(level, Math.floor(s.x / TILE), Math.floor(s.y / TILE)))) {
    s.done = true;
    return false;
  }
  return true;
}

/** The first monster a shot touches now, if any. */
export function shotTouches(s: Shot, targets: Iterable<Target>, shotRadius = 4): number | null {
  for (const target of targets) {
    if (Math.hypot(target.x - s.x, target.y - s.y) <= KINDS[target.kind].radius + shotRadius) return target.id;
  }
  return null;
}

/** What is left of a blow after armour, and the warrior's shield when up. Never less than 1. */
export function reduced(damage: number, cut: number, shield: number): number {
  return Math.max(1, Math.round(damage * (1 - cut) * (1 - shield)));
}
