import { describe, expect, it } from 'vitest';
import { deepest, FEAT_KIND, guardians, merge, readFeat, type Feat } from './feats';

function value(id: number, by: number, data: Record<string, unknown>, name: string | null = `p${by}`) {
  return { id, creator_id: by, creator_username: name, data: { kind: FEAT_KIND, ...data } };
}

function feat(id: number, by: number, data: Record<string, unknown>): Feat {
  const read = readFeat(value(id, by, data));
  if (!read) throw new Error('not a feat');
  return read;
}

describe('feats', () => {
  it('reads a floor and a guardian, and checks what anyone could have written', () => {
    expect(feat(1, 5, { sta: 'sprat', run: 'ab', sprat: 4, klasa: 'archer', nivo: 3 })).toMatchObject({ by: 5, byName: 'p5', sprat: 4 });

    const party = [{ profile_id: 5, username: 'ana', klasa: 'healer', nivo: 2 }, { bad: true }];
    const boss = feat(2, 5, { sta: 'cuvar', run: 'ab', sprat: 5, klasa: 'healer', nivo: 2, ekipa: party });
    expect(boss.ekipa).toEqual([party[0]]);

    expect(readFeat(value(3, 5, { sta: 'sprat', run: 'ab', sprat: 0, klasa: 'archer', nivo: 1 }))).toBeNull();
    expect(readFeat(value(3, 5, { sta: 'sprat', run: 'ab', sprat: 2, klasa: 'mage', nivo: 1 }))).toBeNull();
    expect(readFeat(value(3, 5, { sta: 'sprat', run: 'ab', sprat: 2, klasa: 'archer', nivo: 99 }))).toBeNull();
    expect(readFeat(value(3, 5, { sta: 'cuvar', run: 'ab', sprat: 5, klasa: 'archer', nivo: 1 }))).toBeNull();
    expect(readFeat({ id: 3, creator_id: 5, creator_username: null, data: { kind: 'other' } })).toBeNull();
    expect(readFeat(value(4, 5, { sta: 'sprat', run: 'ab', sprat: 2, klasa: 'archer', nivo: 1 }, null))?.byName).toBe('?');
  });

  it('keeps each player’s deepest floor, deepest first', () => {
    const feats = [
      feat(1, 5, { sta: 'sprat', run: 'a', sprat: 3, klasa: 'archer', nivo: 2 }),
      feat(2, 5, { sta: 'sprat', run: 'b', sprat: 8, klasa: 'archer', nivo: 6 }),
      feat(3, 6, { sta: 'sprat', run: 'b', sprat: 6, klasa: 'warrior', nivo: 5 }),
      feat(4, 6, { sta: 'cuvar', run: 'b', sprat: 10, klasa: 'warrior', nivo: 7, ekipa: [] }),
    ];
    expect(deepest(feats).map((d) => [d.profile_id, d.sprat])).toEqual([[5, 8], [6, 6]]);
  });

  it('shows a guardian once even if two pages wrote it', () => {
    const feats = [
      feat(1, 5, { sta: 'cuvar', run: 'a', sprat: 5, klasa: 'archer', nivo: 2, ekipa: [] }),
      feat(2, 6, { sta: 'cuvar', run: 'a', sprat: 5, klasa: 'warrior', nivo: 2, ekipa: [] }),
      feat(3, 6, { sta: 'cuvar', run: 'a', sprat: 10, klasa: 'warrior', nivo: 4, ekipa: [] }),
    ];
    expect(guardians(feats).map((g) => [g.id, g.sprat])).toEqual([[3, 10], [2, 5]]);
  });

  it('merges newest first without repeats', () => {
    const a = feat(1, 5, { sta: 'sprat', run: 'a', sprat: 2, klasa: 'archer', nivo: 1 });
    const b = feat(2, 5, { sta: 'sprat', run: 'a', sprat: 3, klasa: 'archer', nivo: 1 });
    expect(merge([a], [b, a]).map((f) => f.id)).toEqual([2, 1]);
  });
});
