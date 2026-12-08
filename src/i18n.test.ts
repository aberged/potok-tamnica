import { describe, expect, it } from 'vitest';
import { ENGLISH, KEYS, language, toCyrillic, translator } from './i18n';

describe('words', () => {
  it('has every key in English, with the same blanks', () => {
    const sr = translator('sr');
    for (const key of KEYS) {
      expect(ENGLISH[key], key).toBeTruthy();
      const blanks = (text: string) => (text.match(/\{\d\}/g) ?? []).sort().join();
      expect(blanks(ENGLISH[key]), key).toBe(blanks(sr(key, '{0}', '{1}', '{2}').replace(/\{(\d)\}/g, '{$1}')));
    }
    expect(Object.keys(ENGLISH).sort()).toEqual([...KEYS].sort());
  });

  it('writes Cyrillic from the Latin, pairs first', () => {
    expect(toCyrillic('Tamnica')).toBe('Тамница');
    expect(toCyrillic('Ljubav, njiva i džep')).toBe('Љубав, њива и џеп');
    expect(toCyrillic('Čuvar sprata')).toBe('Чувар спрата');
  });

  it('fills the blanks after the conversion', () => {
    const t = translator('sr-Cyrl');
    expect(t('floor', 7)).toBe('Спрат 7');
    expect(t('youFell', 'E')).toContain('E');
    expect(translator('en')('countStairs', 3, 2)).toBe('To floor 3 in 2');
  });

  it('knows the three languages and falls back to Serbian', () => {
    expect(language('en')).toBe('en');
    expect(language('sr-Cyrl')).toBe('sr-Cyrl');
    expect(language('de')).toBe('sr');
    expect(language('')).toBe('sr');
  });
});
