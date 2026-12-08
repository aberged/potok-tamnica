// This page's player: moving, attacking, the class's skill, potions, falling
// and being picked up. What it does goes out as events with its next message.

import { move, onRect, spawnPoint, type Level } from './dungeon';
import { approach, distance, limit, type Body, type Point, type Steer } from './geometry';
import { reduced, shot, swingHits } from './combat';
import {
  CLASSES,
  MAX_POTIONS,
  PLAYER_RADIUS,
  POTION_HEAL,
  mendOf,
  shieldOf,
  statsOf,
  volleyOf,
  type ClassId,
  type Hero,
  type Stats,
} from './hero';
import type { Game } from './game';
import type { PlayerEvent } from './protocol';
import type { PlayerState } from './net';
import type { World } from './world';

/** What the player asks for this step. */
export type Input = {
  move: Steer;
  /** Where to aim, as an angle; null to face the way of moving. */
  aim: number | null;
  attack: boolean;
  /** The skill was asked for since the last step. */
  skill: boolean;
  potion: boolean;
  /** Held: picking someone up. */
  act: boolean;
};

export const NO_INPUT: Input = { move: { x: 0, y: 0 }, aim: null, attack: false, skill: false, potion: false, act: false };

const ACCELERATION = 1800;
/** Picking someone up takes this long, this close. */
export const REVIVE_MS = 2_000;
export const REVIVE_REACH = 46;
/** A player picked up, or a fallen one going down the stairs, stands with this share of life. */
export const REVIVE_SHARE = 0.3;
const POTION_COOLDOWN_MS = 1_000;

/** Someone else, as this player sees them, for picking up. */
export type Mate = Point & { id: number; down: boolean };

export class Player {
  cls: ClassId;
  hero: Hero;
  stats: Stats;
  body: Body = { x: 0, y: 0, vx: 0, vy: 0 };
  facing = 0;
  hp: number;
  down = false;
  cd = 0;
  skillCd = 0;
  /** Ms left of the warrior's shield. */
  shield = 0;
  potionCd = 0;
  /** Whom this player is picking up, and for how long already. */
  reviving: { id: number; ms: number } | null = null;
  /** Ms since the last blow taken, for the red flash. */
  hurtAgo = Infinity;
  /** The swing's animation, from 1 down to 0. */
  swing = 0;
  events: PlayerEvent[] = [];
  /** The character changed (potions, for now): it needs keeping. */
  onChanged: () => void = () => {};

  constructor(cls: ClassId, hero: Hero) {
    this.cls = cls;
    this.hero = hero;
    this.stats = statsOf(cls, hero);
    this.hp = this.stats.maxHp;
  }

  /** The character changed (a level, gear): life grows with the most, and never past it. */
  setHero(hero: Hero) {
    const before = this.stats.maxHp;
    this.hero = hero;
    this.stats = statsOf(this.cls, hero);
    if (this.stats.maxHp > before && !this.down) this.hp += this.stats.maxHp - before;
    this.hp = Math.min(this.hp, this.stats.maxHp);
  }

  /** Into a new place, at the `index`-th place to come in, standing. */
  respawn(level: Level, index: number, full: boolean) {
    const at = spawnPoint(level, index);
    this.body = { x: at.x, y: at.y, vx: 0, vy: 0 };
    if (this.down || full) {
      this.down = false;
      this.hp = full ? this.stats.maxHp : Math.max(this.hp, Math.round(this.stats.maxHp * REVIVE_SHARE));
    }
    this.reviving = null;
    this.shield = 0;
    this.cd = 300;
  }

  alive(): boolean {
    return !this.down;
  }

  /** A blow, before armour. Returns what was taken off. */
  takeDamage(raw: number): number {
    if (this.down) return 0;
    const taken = reduced(raw, this.stats.cut, this.shield > 0 ? shieldOf(this.stats.tier).cut : 0);
    this.hp = Math.max(0, this.hp - taken);
    this.hurtAgo = 0;
    if (this.hp <= 0) {
      this.down = true;
      this.body.vx = 0;
      this.body.vy = 0;
      this.shield = 0;
      this.reviving = null;
    }
    return taken;
  }

  heal(amount: number): number {
    if (this.down) return 0;
    const before = this.hp;
    this.hp = Math.min(this.stats.maxHp, this.hp + Math.round(amount));
    return this.hp - before;
  }

  /** Picked up off the floor by someone. */
  revive() {
    if (!this.down) return;
    this.down = false;
    this.hp = Math.round(this.stats.maxHp * REVIVE_SHARE);
    this.hurtAgo = Infinity;
  }

  /** The skill's time left to wait, as a share of its cooldown (0 = ready). */
  skillWait(): number {
    return this.skillCd / CLASSES[this.cls].skillMs;
  }

  /** One step: moving, attacking and the rest. `mates` are the others, for picking up. */
  step(dtMs: number, input: Input, world: World, mates: readonly Mate[]) {
    const dt = dtMs / 1000;
    this.cd = Math.max(0, this.cd - dtMs);
    this.skillCd = Math.max(0, this.skillCd - dtMs);
    this.shield = Math.max(0, this.shield - dtMs);
    this.potionCd = Math.max(0, this.potionCd - dtMs);
    this.hurtAgo += dtMs;
    this.swing = Math.max(0, this.swing - dtMs / 220);

    if (this.down) {
      this.body.vx = 0;
      this.body.vy = 0;
      return;
    }

    // Moving; picking someone up keeps the feet still.
    const want = this.reviving ? { x: 0, y: 0 } : limit(input.move);
    const speed = this.stats.speed;
    this.body.vx = approach(this.body.vx, want.x * speed, ACCELERATION * dt);
    this.body.vy = approach(this.body.vy, want.y * speed, ACCELERATION * dt);
    this.body = move(world.level, this.body, PLAYER_RADIUS, dt);

    if (input.aim !== null) this.facing = input.aim;
    else if (Math.hypot(want.x, want.y) > 0.2) this.facing = Math.atan2(want.y, want.x);

    const fighting = world.level.kind === 'floor';
    if (fighting && input.attack && this.cd <= 0) this.attack(world);
    if (fighting && input.skill && this.skillCd <= 0) this.useSkill(world);

    if (input.potion && this.potionCd <= 0 && this.hero.pot > 0 && this.hp < this.stats.maxHp) {
      this.potionCd = POTION_COOLDOWN_MS;
      this.hero = { ...this.hero, pot: Math.min(MAX_POTIONS, this.hero.pot) - 1 };
      const healed = this.heal(this.stats.maxHp * POTION_HEAL);
      world.number(this.body.x, this.body.y - 18, `+${healed}`, 'heal');
      this.onChanged();
    }

    this.pickUp(dtMs, input.act, mates);
  }

  private pickUp(dtMs: number, held: boolean, mates: readonly Mate[]) {
    const fallen = held
      ? mates.filter((m) => m.down && distance(m, this.body) <= REVIVE_REACH).sort((a, b) => distance(a, this.body) - distance(b, this.body))[0]
      : undefined;
    if (!fallen) {
      this.reviving = null;
      return;
    }
    if (!this.reviving || this.reviving.id !== fallen.id) this.reviving = { id: fallen.id, ms: 0 };
    this.reviving.ms += dtMs;
    if (this.reviving.ms >= REVIVE_MS) {
      this.events.push(['r', fallen.id]);
      this.reviving = null;
    }
  }

  private roll(base: number): number {
    return Math.round(base * (0.9 + Math.random() * 0.2) * 10) / 10;
  }

  private attack(world: World) {
    const base = CLASSES[this.cls];
    this.cd = this.stats.attackMs;
    const angle = this.facing;
    const muzzle = { x: this.body.x + Math.cos(angle) * 12, y: this.body.y + Math.sin(angle) * 12 };

    switch (base.attack) {
      case 'swing': {
        this.swing = 1;
        const ids = swingHits(this.body, angle, base.reach, base.arc, world.targets());
        if (ids.length > 0) world.hit(ids.map((id): [number, number] => [id, this.roll(this.stats.dmg)]));
        this.events.push(['w', Math.round(angle * 1000)]);
        break;
      }
      case 'arrow':
        world.fire(shot(muzzle, angle, base.shotSpeed, base.reach, 'arrow', 'mine', this.roll(this.stats.dmg)));
        this.events.push(['s', 0, Math.round(muzzle.x), Math.round(muzzle.y), Math.round(angle * 1000)]);
        break;
      case 'fire':
        world.fire(shot(muzzle, angle, base.shotSpeed, base.reach, 'fire', 'mine', this.roll(this.stats.dmg), base.splash));
        this.events.push(['s', 1, Math.round(muzzle.x), Math.round(muzzle.y), Math.round(angle * 1000)]);
        break;
    }
  }

  private useSkill(world: World) {
    const base = CLASSES[this.cls];
    this.skillCd = base.skillMs;
    const tier = this.stats.tier;

    switch (this.cls) {
      case 'warrior':
        this.shield = shieldOf(tier).ms;
        world.fx.push({ kind: 'ring', x: this.body.x, y: this.body.y, t: 0, life: 500, r: shieldOf(tier).taunt * 0.5 });
        break;
      case 'archer': {
        const volley = volleyOf(tier);
        for (let i = 0; i < volley.arrows; i++) {
          const angle = this.facing - volley.spread / 2 + (volley.spread * i) / Math.max(1, volley.arrows - 1);
          const from = { x: this.body.x + Math.cos(angle) * 12, y: this.body.y + Math.sin(angle) * 12 };
          world.fire(shot(from, angle, base.shotSpeed, base.reach, 'arrow', 'mine', this.roll(this.stats.dmg * volley.share)));
          this.events.push(['s', 0, Math.round(from.x), Math.round(from.y), Math.round(angle * 1000)]);
        }
        break;
      }
      case 'healer': {
        const mend = mendOf(tier);
        const healed = this.heal(this.stats.maxHp * mend.share);
        if (healed > 0) world.number(this.body.x, this.body.y - 18, `+${healed}`, 'heal');
        world.fx.push({ kind: 'ring', x: this.body.x, y: this.body.y, t: 0, life: 600, r: mend.radius });
        this.events.push(['x', Math.round(mend.share * 100), mend.radius]);
        break;
      }
    }
  }

  /** Whether this player stands on the way out of `rect`'s kind, for the hint. */
  standsOn(level: Level, which: 'exit' | 'up'): boolean {
    return onRect(which === 'exit' ? level.exit : level.up, this.body);
  }

  state(game: Game): PlayerState {
    return {
      r: game.phase === 'floor' ? game.run : '',
      f: game.phase === 'floor' ? game.floor : 0,
      x: Math.round(this.body.x),
      y: Math.round(this.body.y),
      vx: Math.round(this.body.vx),
      vy: Math.round(this.body.vy),
      o: Math.round(this.facing * 100),
      hp: Math.round(this.hp),
      mh: this.stats.maxHp,
      c: this.cls,
      l: this.hero.lvl,
      s: this.down ? 1 : 0,
      sk: this.shield > 0 ? 1 : 0,
      cp: this.hero.cp,
    };
  }
}
