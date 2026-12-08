// The heroes: the three classes, levels, gear, and the character as it is
// kept in the player's personal memory between plays.

export type ClassId = 'warrior' | 'archer' | 'healer';
export const CLASS_IDS: readonly ClassId[] = ['warrior', 'archer', 'healer'];

export const PLAYER_RADIUS = 11;
export const MAX_LEVEL = 30;
export const MAX_POTIONS = 5;
/** A potion gives back this share of the most life. */
export const POTION_HEAL = 0.4;
/** Levels at which the skill gets stronger. */
export const SKILL_TIERS = [3, 6, 10] as const;

export type ClassStats = {
  hp: number;
  speed: number;
  dmg: number;
  /** Ms between two attacks. */
  attackMs: number;
  attack: 'swing' | 'arrow' | 'fire';
  /** A swing reaches this far; a shot flies this far. */
  reach: number;
  /** A swing's width, in radians. */
  arc: number;
  shotSpeed: number;
  /** A fire bolt also burns this close to where it hits. */
  splash: number;
  skillMs: number;
};

export const CLASSES: Record<ClassId, ClassStats> = {
  warrior: { hp: 120, speed: 150, dmg: 15, attackMs: 480, attack: 'swing', reach: 48, arc: 1.9, shotSpeed: 0, splash: 0, skillMs: 10_000 },
  archer: { hp: 85, speed: 165, dmg: 11, attackMs: 420, attack: 'arrow', reach: 440, arc: 0, shotSpeed: 520, splash: 0, skillMs: 6_500 },
  healer: { hp: 80, speed: 155, dmg: 13, attackMs: 620, attack: 'fire', reach: 380, arc: 0, shotSpeed: 360, splash: 34, skillMs: 12_000 },
};

/** The warrior's shield: how long, how much it takes off, and how far it calls the monsters. */
export function shieldOf(tier: number) {
  return { ms: 3_000 + 500 * tier, cut: 0.6 + 0.05 * tier, taunt: 240 };
}

/** The archer's volley: how many arrows, how wide, and how hard each one hits. */
export function volleyOf(tier: number) {
  return { arrows: 7 + 2 * tier, spread: 0.9, share: 0.8 };
}

/** The healer's mending: the share of each one's most life, and how far it reaches. */
export function mendOf(tier: number) {
  return { share: 0.35 + 0.08 * tier, radius: 150 };
}

export function skillTier(level: number): number {
  return SKILL_TIERS.filter((at) => level >= at).length;
}

// --- Gear

export type Slot = 'w' | 'a' | 'c';
export const SLOTS: readonly Slot[] = ['w', 'a', 'c'];
/** Quality 0 to 4, item level from 1. */
export type Item = { q: number; l: number };
export const QUALITIES = 5;

/** What an item adds: damage for a weapon, armour for armour, life for a charm. */
export function power(slot: Slot, item: Item | null): number {
  if (!item) return 0;
  const quality = 1 + 0.3 * item.q;
  switch (slot) {
    case 'w':
      return Math.round((2 + item.l * 1.1) * quality * 10) / 10;
    case 'a':
      return Math.round((4 + item.l * 1.6) * quality * 10) / 10;
    case 'c':
      return Math.round((8 + item.l * 4) * quality);
  }
}

export function better(slot: Slot, item: Item, current: Item | null): boolean {
  return power(slot, item) > power(slot, current);
}

/** Gold for an item not worth wearing. */
export function sellValue(item: Item): number {
  return Math.round((4 + item.l * 2) * (1 + item.q));
}

export function potionPrice(level: number): number {
  return 20 + 2 * level;
}

/** The smith makes an item one level better, up to a few above the hero. */
export function upgradePrice(item: Item | null): number {
  const l = item?.l ?? 0;
  const q = item?.q ?? 0;
  return Math.round(30 + 18 * l * (1 + 0.5 * q));
}

export function upgradeCap(level: number): number {
  return level + 3;
}

// --- The character

export type Hero = {
  lvl: number;
  xp: number;
  gold: number;
  pot: number;
  eq: Record<Slot, Item | null>;
  /** The deepest floor a descent may start at: past every guardian it beat. */
  cp: number;
  /** The deepest floor it reached. */
  best: number;
  kills: number;
  bosses: number;
};

export type Save = { v: 1; cur: ClassId | null; heroes: Partial<Record<ClassId, Hero>> };

export const SAVE_KEY = 'lik';

export function newHero(): Hero {
  return {
    lvl: 1,
    xp: 0,
    gold: 0,
    pot: 2,
    eq: { w: { q: 0, l: 1 }, a: { q: 0, l: 1 }, c: null },
    cp: 1,
    best: 0,
    kills: 0,
    bosses: 0,
  };
}

export function emptySave(): Save {
  return { v: 1, cur: null, heroes: {} };
}

/** Experience to go from `level` to the next one. */
export function xpToNext(level: number): number {
  return Math.round(40 * Math.pow(level, 1.5));
}

/** Experience gained, and how many levels it brought. */
export function addXp(hero: Hero, xp: number): { hero: Hero; gained: number } {
  let { lvl, xp: have } = hero;
  have += Math.max(0, Math.round(xp));
  let gained = 0;
  while (lvl < MAX_LEVEL && have >= xpToNext(lvl)) {
    have -= xpToNext(lvl);
    lvl += 1;
    gained += 1;
  }
  if (lvl >= MAX_LEVEL) have = 0;
  return { hero: { ...hero, lvl, xp: have }, gained };
}

export type Stats = {
  maxHp: number;
  dmg: number;
  armor: number;
  /** The share of a blow armour takes off. */
  cut: number;
  speed: number;
  attackMs: number;
  tier: number;
};

export function statsOf(cls: ClassId, hero: Hero): Stats {
  const base = CLASSES[cls];
  const armor = power('a', hero.eq.a);
  return {
    maxHp: Math.round(base.hp * (1 + 0.08 * (hero.lvl - 1)) + power('c', hero.eq.c)),
    dmg: Math.round((base.dmg * (1 + 0.07 * (hero.lvl - 1)) + power('w', hero.eq.w)) * 10) / 10,
    armor,
    cut: armor / (armor + 60),
    speed: base.speed,
    attackMs: base.attackMs,
    tier: skillTier(hero.lvl),
  };
}

// --- Reading what was kept: whatever the memory holds, a sound character comes out.

function whole(value: unknown, low: number, high: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(high, Math.max(low, Math.round(value)));
}

function readItem(value: unknown): Item | null {
  if (typeof value !== 'object' || value === null) return null;
  const item = value as Record<string, unknown>;
  return { q: whole(item.q, 0, QUALITIES - 1, 0), l: whole(item.l, 1, 999, 1) };
}

export function readHero(value: unknown): Hero | null {
  if (typeof value !== 'object' || value === null) return null;
  const hero = value as Record<string, unknown>;
  const eq = (typeof hero.eq === 'object' && hero.eq !== null ? hero.eq : {}) as Record<string, unknown>;
  const lvl = whole(hero.lvl, 1, MAX_LEVEL, 1);
  return {
    lvl,
    xp: lvl >= MAX_LEVEL ? 0 : whole(hero.xp, 0, xpToNext(lvl) - 1, 0),
    gold: whole(hero.gold, 0, 1e9, 0),
    pot: whole(hero.pot, 0, MAX_POTIONS, 0),
    eq: { w: readItem(eq.w), a: readItem(eq.a), c: readItem(eq.c) },
    cp: whole(hero.cp, 1, 9999, 1),
    best: whole(hero.best, 0, 9999, 0),
    kills: whole(hero.kills, 0, 1e9, 0),
    bosses: whole(hero.bosses, 0, 1e9, 0),
  };
}

export function readSave(value: unknown): Save {
  if (typeof value !== 'object' || value === null) return emptySave();
  const save = value as Record<string, unknown>;
  const heroes: Partial<Record<ClassId, Hero>> = {};
  const stored = (typeof save.heroes === 'object' && save.heroes !== null ? save.heroes : {}) as Record<string, unknown>;
  for (const cls of CLASS_IDS) {
    const hero = readHero(stored[cls]);
    if (hero) heroes[cls] = hero;
  }
  const cur = CLASS_IDS.includes(save.cur as ClassId) && heroes[save.cur as ClassId] ? (save.cur as ClassId) : null;
  return { v: 1, cur, heroes };
}
