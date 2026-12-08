import { describe, expect, it } from 'vitest';
import { MAX_LEVEL, addXp, better, newHero, power, readSave, statsOf, xpToNext } from './hero';
import { rollDrops } from './loot';

describe('levels', () => {
  it('climbs a level when the experience is there, and keeps the rest', () => {
    const { hero, gained } = addXp(newHero(), xpToNext(1) + 5);
    expect(gained).toBe(1);
    expect(hero.lvl).toBe(2);
    expect(hero.xp).toBe(5);
  });

  it('climbs several levels at once and stops at the top', () => {
    const { hero } = addXp(newHero(), 10_000_000);
    expect(hero.lvl).toBe(MAX_LEVEL);
    expect(hero.xp).toBe(0);
  });

  it('grows life and damage with the level and the gear', () => {
    const low = statsOf('warrior', newHero());
    const high = statsOf('warrior', { ...newHero(), lvl: 10, eq: { w: { q: 2, l: 9 }, a: { q: 1, l: 9 }, c: { q: 0, l: 9 } } });
    expect(high.maxHp).toBeGreaterThan(low.maxHp);
    expect(high.dmg).toBeGreaterThan(low.dmg);
    expect(high.cut).toBeGreaterThan(low.cut);
    expect(high.cut).toBeLessThan(1);
    expect(high.tier).toBe(3);
  });

  it('weighs gear by quality and level', () => {
    expect(better('w', { q: 1, l: 3 }, { q: 0, l: 3 })).toBe(true);
    expect(better('w', { q: 0, l: 2 }, { q: 0, l: 3 })).toBe(false);
    expect(better('c', { q: 0, l: 1 }, null)).toBe(true);
    expect(power('a', null)).toBe(0);
  });
});

describe('readSave', () => {
  it('gives an empty save for nothing or junk', () => {
    expect(readSave(null)).toEqual({ v: 1, cur: null, heroes: {} });
    expect(readSave('lik')).toEqual({ v: 1, cur: null, heroes: {} });
  });

  it('cuts a doctored character to size', () => {
    const save = readSave({
      v: 1,
      cur: 'archer',
      heroes: { archer: { lvl: 99, xp: -5, gold: 'a lot', pot: 50, eq: { w: { q: 9, l: 0 } }, cp: 0 }, wizard: { lvl: 3 } },
    });
    expect(save.cur).toBe('archer');
    expect(Object.keys(save.heroes)).toEqual(['archer']);
    const archer = save.heroes.archer!;
    expect(archer.lvl).toBe(MAX_LEVEL);
    expect(archer.gold).toBe(0);
    expect(archer.pot).toBe(5);
    expect(archer.eq.w).toEqual({ q: 4, l: 1 });
    expect(archer.eq.a).toBeNull();
    expect(archer.cp).toBe(1);
  });

  it('drops the chosen class when that character is missing', () => {
    expect(readSave({ cur: 'healer', heroes: {} }).cur).toBeNull();
  });
});

describe('loot', () => {
  it('rolls the same drops for the same player and monster, others for another player', () => {
    const a = rollDrops('run1', 4, 7, 'archer', 11);
    expect(rollDrops('run1', 4, 7, 'archer', 11)).toEqual(a);
    const differs = [12, 13, 14, 15, 16].some((me) => JSON.stringify(rollDrops('run1', 4, 7, 'archer', me)) !== JSON.stringify(a));
    expect(differs).toBe(true);
  });

  it('always gives gold, and a guardian a good item and a potion', () => {
    expect(rollDrops('r', 1, 1, 'crawler', 1).some((d) => d.kind === 'gold')).toBe(true);
    const boss = rollDrops('r', 5, 1, 'guardian', 1);
    const item = boss.find((d) => d.kind === 'item');
    expect(item && item.kind === 'item' && item.item.q).toBeGreaterThanOrEqual(2);
    expect(boss.some((d) => d.kind === 'potion')).toBe(true);
  });
});
