// Points, bodies and the few sums everything else shares.

export type Point = { x: number; y: number };
export type Body = Point & { vx: number; vy: number };
/** Where something wants to go: a direction no longer than 1, its length the share of full speed. */
export type Steer = Point;

export const STILL: Steer = { x: 0, y: 0 };

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** At most length 1, so a diagonal is no faster than a straight line. */
export function limit(steer: Steer): Steer {
  const length = Math.hypot(steer.x, steer.y);
  return length > 1 ? { x: steer.x / length, y: steer.y / length } : steer;
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function approach(value: number, target: number, step: number): number {
  if (value < target) return Math.min(value + step, target);
  return Math.max(value - step, target);
}

/** The angle from `a` to `b`, in radians. */
export function angleTo(a: Point, b: Point): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** The smallest turn between two angles, from -π to π. */
export function angleBetween(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
