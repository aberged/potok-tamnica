// What a page knows of the place it is in: the level, the monsters (run by
// this page as the host, or drawn from the host's snapshots), the shots and
// circles in the air, this player's loot on the floor, and what the page has
// seen of the map. Damage to this page's player goes out through `onHurt`.

import { campLevel, flowField, floorLevel, TILE, type Level } from './dungeon';
import { distance, type Body, type Point } from './geometry';
import { circleHits, shot, shotTouches, stepShot, type Shot, type Target } from './combat';
import { KINDS, hurt, spawnMonsters, stepMonsters, type Monster, type MonsterEvent, type Prey } from './monsters';
import { deadSet, eventOf, eventRow, monsterRow, readDeadSet, type MonsterEventRow, type SnapMsg } from './protocol';
import { samePlace, type Game } from './game';
import type { SnapState } from './net';
import type { Drop } from './loot';
import { PLAYER_RADIUS } from './hero';

export type FxKind = 'dmg' | 'hurt' | 'heal' | 'gold' | 'xp' | 'swing' | 'ring' | 'burst' | 'fall' | 'level';

export type Fx = Point & {
  kind: FxKind;
  /** Ms since it began, and how long it lasts. */
  t: number;
  life: number;
  text?: string;
  angle?: number;
  r?: number;
  /** A player's colour, for rings and swings. */
  hue?: number;
};

/** A circle on the floor that bursts when `left` runs out. */
export type Blast = Point & { r: number; left: number; total: number; damage: number };

/** Loot on the floor, this player's own. */
export type Pickup = Point & { drop: Drop; t: number };

/** How long a monster shows a hit. */
const FLASH_MS = 120;
/** A drawn monster catches up with the host's word at this rate (per second). */
const SMOOTHING = 14;
/** Further than this it jumps. */
const SNAP_DISTANCE = 140;
/** The host's way for monsters to walk round walls, made again this often. */
const FIELD_EVERY_MS = 300;
/** Loot comes to a player this close, and is picked up closer still. */
const MAGNET = 70;
const PICK = 16;
/** How far a page sees around its player and the party, in tiles. */
const SIGHT = 6;

export class World {
  level: Level = campLevel();
  /** The place this world is: the game it was built for. */
  place: Game | null = null;
  monsters = new Map<number, Monster>();
  dead = new Set<number>();
  /** Where monsters are drawn: glided toward the host's word on other pages, the same on the host. */
  shown = new Map<number, Body>();
  flash = new Map<number, number>();
  /** Monsters winding up, from the host's snapshot, for drawing. */
  winding = new Set<number>();
  shots: Shot[] = [];
  blasts: Blast[] = [];
  pickups: Pickup[] = [];
  fx: Fx[] = [];
  explored = new Uint8Array(0);
  /** Bumped whenever more of the map is seen, for the renderer's fog. */
  exploredVersion = 0;
  /** The host's monster events not yet sent. */
  private pending: MonsterEvent[] = [];
  private field: Uint16Array | null = null;
  private fieldAge = Infinity;

  /** This page's player, for blows and shots that may hurt it. */
  me: { id: number | null; at: () => Point; alive: () => boolean } = { id: null, at: () => ({ x: 0, y: 0 }), alive: () => false };
  /** This page's player takes `damage` (before armour), from `from`. */
  onHurt: (damage: number) => void = () => {};
  /** A monster fell. */
  onKill: (monster: Monster, by: number) => void = () => {};
  /** This page's own shot or splash reached monsters: the hits to tell the host. */
  onHits: (hits: [number, number][]) => void = () => {};

  /**
   * Goes to the place `game` names, if this world is not there yet. Returns
   * true when it moved: a new level, its monsters, nothing in the air.
   */
  enter(game: Game): boolean {
    if (this.place && samePlace(this.place, game)) {
      this.place = game;
      return false;
    }
    this.place = game;
    this.level = game.phase === 'floor' ? floorLevel(game.seed, game.floor) : campLevel();
    this.monsters = game.phase === 'floor' ? spawnMonsters(this.level, game.party) : new Map();
    this.dead = new Set();
    this.shown = new Map([...this.monsters.values()].map((m) => [m.id, { x: m.x, y: m.y, vx: 0, vy: 0 }]));
    this.flash.clear();
    this.winding.clear();
    this.shots = [];
    this.blasts = [];
    this.pickups = [];
    this.fx = this.fx.filter((fx) => fx.kind === 'level');
    this.pending = [];
    this.field = null;
    this.fieldAge = Infinity;
    this.explored = new Uint8Array(this.level.w * this.level.h);
    if (this.level.kind === 'camp') this.explored.fill(1);
    this.exploredVersion += 1;
    return true;
  }

  bossAlive(): boolean {
    for (const m of this.monsters.values()) if (m.kind === 'guardian' && m.hp > 0) return true;
    return false;
  }

  /** The monsters as blows see them: where they are drawn. */
  targets(): Target[] {
    const out: Target[] = [];
    for (const m of this.monsters.values()) {
      const at = this.shown.get(m.id) ?? m;
      out.push({ id: m.id, kind: m.kind, x: at.x, y: at.y });
    }
    return out;
  }

  // --- The host

  /** The host's step of the hunt: its events take effect here too, and go out with the next snapshot. */
  hostStep(dtMs: number, prey: readonly Prey[]) {
    if (this.level.kind !== 'floor') return;
    this.fieldAge += dtMs;
    if (this.fieldAge >= FIELD_EVERY_MS) {
      this.fieldAge = 0;
      const sources = prey.filter((p) => p.alive);
      this.field = sources.length > 0 ? flowField(this.level, sources) : null;
    }
    for (const event of stepMonsters(this.level, this.monsters, prey, this.field, dtMs)) this.happen(event, true);
    this.winding.clear();
    for (const m of this.monsters.values()) {
      this.shown.set(m.id, { x: m.x, y: m.y, vx: m.vx, vy: m.vy });
      if (m.wind > 0) this.winding.add(m.id);
    }
  }

  /** A player's hits, on the host. */
  hostHits(from: number, hits: readonly (readonly [number, number])[]) {
    for (const [id, damage] of hits) {
      this.flash.set(id, FLASH_MS);
      const fall = hurt(this.monsters, id, damage, from);
      if (fall) this.happen(fall, true);
    }
  }

  snapshot(): SnapState | null {
    if (!this.place || this.place.phase !== 'floor') return null;
    const rows = [...this.monsters.values()].filter((m) => m.awake).map(monsterRow);
    const ev = this.pending.splice(0, 40).map(eventRow);
    return { r: this.place.run, f: this.place.floor, dd: deadSet(this.dead), ms: rows.slice(0, 110), ev };
  }

  // --- The other pages

  /** The host's snapshot: what its monsters did, who fell, and where the awake ones are. */
  applySnap(message: SnapMsg) {
    if (!this.place || message.r !== this.place.run || message.f !== this.place.floor) return;
    for (const row of message.ev) this.happen(eventOf(row as MonsterEventRow), false);
    for (const id of readDeadSet(message.dd)) {
      if (this.dead.has(id)) continue;
      // Fell before this page came, or its fall was lost: gone, without loot.
      this.dead.add(id);
      this.monsters.delete(id);
    }
    this.winding.clear();
    for (const [id, x, y, hp, flags] of message.ms) {
      const m = this.monsters.get(id);
      if (!m) continue;
      if (hp < m.hp) this.flash.set(id, FLASH_MS);
      m.x = x;
      m.y = y;
      m.hp = hp;
      m.awake = (flags & 1) === 1;
      if (flags & 2) this.winding.add(id);
    }
  }

  /** Drawn monsters move toward where the host says they are. */
  glide(dtMs: number) {
    const share = 1 - Math.exp((-dtMs / 1000) * SMOOTHING);
    for (const m of this.monsters.values()) {
      const shown = this.shown.get(m.id);
      if (!shown || distance(shown, m) > SNAP_DISTANCE) {
        this.shown.set(m.id, { x: m.x, y: m.y, vx: 0, vy: 0 });
        continue;
      }
      const vx = (m.x - shown.x) * share;
      const vy = (m.y - shown.y) * share;
      shown.x += vx;
      shown.y += vy;
      shown.vx = vx * (1000 / Math.max(dtMs, 1));
      shown.vy = vy * (1000 / Math.max(dtMs, 1));
    }
  }

  // --- Everyone

  /** A monster event, on the host as it happens and on the others from the snapshot. */
  private happen(event: MonsterEvent, host: boolean) {
    if (host) this.pending.push(event);
    switch (event.e) {
      case 'h':
        if (event.to === this.me.id && this.me.alive()) this.onHurt(event.d);
        break;
      case 's':
        this.shots.push(shot({ x: event.x, y: event.y }, event.a, event.v, 700, 'bone', 'monster', event.d));
        break;
      case 'b':
        this.blasts.push({ x: event.x, y: event.y, r: event.r, left: event.t, total: Math.max(event.t, 1), damage: event.d });
        break;
      case 'k': {
        const m = this.monsters.get(event.m);
        const at = this.shown.get(event.m) ?? m;
        if (at) this.fx.push({ kind: 'fall', x: at.x, y: at.y, t: 0, life: 500, r: m ? KINDS[m.kind].radius : 12 });
        this.dead.add(event.m);
        if (m) {
          this.monsters.delete(event.m);
          this.onKill({ ...m, x: at?.x ?? m.x, y: at?.y ?? m.y }, event.by);
        }
        this.shown.delete(event.m);
        break;
      }
    }
  }

  /** A shot this page's player fired, which counts its own hits. */
  fire(s: Shot) {
    this.shots.push(s);
  }

  /** Shots, circles, loot and effects, every page alike. */
  step(dtMs: number) {
    const targets = this.targets();
    const me = this.me.at();
    this.shots = this.shots.filter((s) => {
      if (!stepShot(this.level, s, dtMs)) {
        if (s.splash > 0 && s.owner !== 'monster') this.splash(s, targets);
        return false;
      }
      if (s.owner === 'monster') {
        if (this.me.alive() && distance(s, me) <= PLAYER_RADIUS + 4) {
          this.onHurt(s.damage);
          return false;
        }
        return true;
      }
      const hit = shotTouches(s, targets);
      if (hit === null) return true;
      this.flash.set(hit, FLASH_MS);
      if (s.owner === 'mine') {
        if (s.splash > 0) this.splash(s, targets);
        else this.hit([[hit, s.damage]], s);
      } else if (s.splash > 0) {
        this.fx.push({ kind: 'burst', x: s.x, y: s.y, t: 0, life: 300, r: s.splash });
      }
      return false;
    });

    this.blasts = this.blasts.filter((b) => {
      b.left -= dtMs;
      if (b.left > 0) return true;
      this.fx.push({ kind: 'burst', x: b.x, y: b.y, t: 0, life: 380, r: b.r });
      if (this.me.alive() && distance(b, me) <= b.r + PLAYER_RADIUS * 0.5) this.onHurt(b.damage);
      return false;
    });

    for (const [id, ms] of this.flash) {
      if (ms <= dtMs) this.flash.delete(id);
      else this.flash.set(id, ms - dtMs);
    }

    for (const fx of this.fx) fx.t += dtMs;
    this.fx = this.fx.filter((fx) => fx.t < fx.life);
    for (const p of this.pickups) p.t += dtMs;

    this.see(me);
  }

  private splash(s: Shot, targets: Target[]) {
    this.fx.push({ kind: 'burst', x: s.x, y: s.y, t: 0, life: 300, r: s.splash });
    if (s.owner !== 'mine') return;
    const hits = circleHits(s, s.splash, targets).map((id): [number, number] => [id, s.damage]);
    if (hits.length > 0) this.hit(hits, s);
  }

  /** This page's player hit monsters: numbers over them, and word to the host. */
  hit(hits: [number, number][], at?: Point) {
    for (const [id, damage] of hits) {
      const m = this.shown.get(id) ?? at;
      if (m) this.number(m.x, m.y - 14, String(Math.round(damage)), 'dmg');
    }
    this.onHits(hits);
  }

  number(x: number, y: number, text: string, kind: FxKind) {
    this.fx.push({ kind, x: x + (Math.random() - 0.5) * 10, y, t: 0, life: 900, text });
  }

  /** Loot comes to the player when close, and is taken when touched. Returns what was taken. */
  collect(at: Point, dtMs: number): Drop[] {
    const taken: Drop[] = [];
    this.pickups = this.pickups.filter((p) => {
      if (p.t < 350) return true;
      const d = distance(p, at);
      if (d <= PICK) {
        taken.push(p.drop);
        return false;
      }
      if (d < MAGNET) {
        const pull = Math.min(1, (dtMs / 1000) * 9);
        p.x += (at.x - p.x) * pull;
        p.y += (at.y - p.y) * pull;
      }
      return true;
    });
    return taken;
  }

  /** Drops from a fallen monster, spread a little around where it fell. */
  drop(at: Point, drops: readonly Drop[]) {
    drops.forEach((drop, i) => {
      const turn = i * 2.4 + Math.random();
      this.pickups.push({ x: at.x + Math.cos(turn) * 12, y: at.y + Math.sin(turn) * 12, drop, t: 0 });
    });
  }

  /** The map around `points` is seen from now on. */
  see(...points: Point[]) {
    if (this.level.kind === 'camp') return;
    let more = false;
    for (const p of points) {
      const cx = Math.floor(p.x / TILE);
      const cy = Math.floor(p.y / TILE);
      for (let y = cy - SIGHT; y <= cy + SIGHT; y++) {
        if (y < 0 || y >= this.level.h) continue;
        for (let x = cx - SIGHT; x <= cx + SIGHT; x++) {
          if (x < 0 || x >= this.level.w) continue;
          if ((x - cx) ** 2 + (y - cy) ** 2 > SIGHT * SIGHT) continue;
          const i = y * this.level.w + x;
          if (this.explored[i]) continue;
          this.explored[i] = 1;
          more = true;
        }
      }
    }
    if (more) this.exploredVersion += 1;
  }
}
