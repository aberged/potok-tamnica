// The heroes of the group: feats kept as the app's values, since the room
// keeps nothing. A player writes one when they reach a floor deeper than
// ever before, and the host one for the party when a guardian falls.
// Who wrote a value is Potok's word (`creator_id`); the rest is checked.

import type { PotokData, PotokValue } from './potok';
import { CLASS_IDS, MAX_LEVEL, type ClassId } from './hero';
import { MAX_FLOOR } from './game';

export const FEAT_KIND = 'tamnica-podvig';
/** How many values the list reads: the newest, enough for the board. */
export const FEATS_READ = 200;
export const PARTY_MAX = 12;

export type PartyMember = { profile_id: number; username: string; klasa: ClassId; nivo: number };

export type FeatData = {
  kind: typeof FEAT_KIND;
  /** "sprat": a floor reached; "cuvar": a guardian beaten. */
  sta: 'sprat' | 'cuvar';
  run: string;
  sprat: number;
  klasa: ClassId;
  nivo: number;
  ekipa?: PartyMember[];
};

export type Feat = FeatData & { id: number; by: number; byName: string };

function whole(value: unknown, low: number, high: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high ? value : null;
}

function readMember(value: unknown): PartyMember | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Record<string, unknown>;
  const nivo = whole(m.nivo, 1, MAX_LEVEL);
  if (!Number.isSafeInteger(m.profile_id) || typeof m.username !== 'string' || m.username.length > 80) return null;
  if (!CLASS_IDS.includes(m.klasa as ClassId) || nivo === null) return null;
  return { profile_id: m.profile_id as number, username: m.username, klasa: m.klasa as ClassId, nivo };
}

/** A value as a feat, or null: any member may write any value, so check it. */
export function readFeat(value: Pick<PotokValue<PotokData>, 'id' | 'data' | 'creator_id' | 'creator_username'>): Feat | null {
  const data = value.data as Record<string, unknown> | null;
  if (!data || data.kind !== FEAT_KIND) return null;
  if (data.sta !== 'sprat' && data.sta !== 'cuvar') return null;
  if (typeof data.run !== 'string' || data.run.length > 40) return null;
  const sprat = whole(data.sprat, 1, MAX_FLOOR);
  const nivo = whole(data.nivo, 1, MAX_LEVEL);
  if (sprat === null || nivo === null || !CLASS_IDS.includes(data.klasa as ClassId)) return null;
  const feat: Feat = {
    kind: FEAT_KIND,
    sta: data.sta,
    run: data.run,
    sprat,
    klasa: data.klasa as ClassId,
    nivo,
    id: value.id,
    by: value.creator_id,
    byName: value.creator_username ?? '?',
  };
  if (data.sta === 'cuvar') {
    if (!Array.isArray(data.ekipa) || data.ekipa.length > PARTY_MAX) return null;
    feat.ekipa = data.ekipa.map(readMember).filter((m) => m !== null);
  }
  return feat;
}

export type Deepest = { profile_id: number; username: string; sprat: number; klasa: ClassId; nivo: number };

/** Each player's deepest floor, deepest first. */
export function deepest(feats: readonly Feat[], limit = 20): Deepest[] {
  const best = new Map<number, Deepest>();
  for (const feat of feats) {
    if (feat.sta !== 'sprat') continue;
    const now = best.get(feat.by);
    if (!now || feat.sprat > now.sprat || (feat.sprat === now.sprat && feat.nivo > now.nivo)) {
      best.set(feat.by, { profile_id: feat.by, username: feat.byName, sprat: feat.sprat, klasa: feat.klasa, nivo: feat.nivo });
    }
  }
  return [...best.values()].sort((a, b) => b.sprat - a.sprat || b.nivo - a.nivo || a.username.localeCompare(b.username)).slice(0, limit);
}

/** The latest guardians beaten, each once (two pages may both have thought they were the host). */
export function guardians(feats: readonly Feat[], limit = 10): Feat[] {
  const seen = new Set<string>();
  return [...feats]
    .filter((feat) => feat.sta === 'cuvar')
    .sort((a, b) => b.id - a.id)
    .filter((feat) => {
      const key = `${feat.run}:${feat.sprat}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

/** Newest first, each value once. */
export function merge(feats: readonly Feat[], more: readonly Feat[]): Feat[] {
  const byId = new Map<number, Feat>();
  for (const feat of [...feats, ...more]) byId.set(feat.id, feat);
  return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, FEATS_READ);
}

/** The latest feats, and from then on every new one. Returns a function that stops listening. */
export function followFeats(show: (feats: Feat[]) => void): () => void {
  let feats: Feat[] = [];

  const stop = window.potok.onNewValue((value: PotokValue<PotokData>) => {
    const feat = readFeat(value);
    if (!feat) return;
    feats = merge(feats, [feat]);
    show(feats);
  });

  // A guest or a page that may not read values simply has no list.
  void window.potok.listValues({ match: { kind: FEAT_KIND }, orderDir: 'desc', limit: FEATS_READ }).then((reply) => {
    if (!reply.ok) return;
    feats = merge(feats, reply.values.map(readFeat).filter((feat) => feat !== null));
    show(feats);
  });

  return stop;
}

export async function saveFeat(feat: FeatData): Promise<void> {
  const reply = await window.potok.insertValue(feat);
  if (!reply.ok) console.warn('tamnica: the feat was not saved', reply.error);
}
