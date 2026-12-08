// Everything around and over the game: the party, the player's life and
// gold, what to do next, the buttons for fingers, and the cards: choosing a
// hero, the smith, the character, the heroes of the group.

import { html, nothing, type TemplateResult } from 'lit-html';
import type { PotokLiveProfile } from './potok';
import type { JoinResult } from './net';
import {
  CLASS_IDS,
  CLASSES,
  MAX_POTIONS,
  potionPrice,
  power,
  upgradeCap,
  upgradePrice,
  xpToNext,
  type ClassId,
  type Hero,
  type Item,
  type Save,
  type Slot,
  type Stats,
} from './hero';
import { COUNT_DESCEND, COUNT_STAIRS, COUNT_UP, type Game } from './game';
import { deepest, guardians, type Feat } from './feats';
import { QUALITY_COLORS, hueOf } from './paint';
import type { Button } from './input';
import type { Translate } from './i18n';

export type Status = JoinResult | 'joining';
export type Panel = 'smith' | 'heroes' | 'character' | 'pick' | null;
export type Toast = { id: number; text: string; tone: 'gold' | 'item' | 'level' | 'info' | 'warn' };

export type Mate = { profile: PotokLiveProfile; cls: ClassId | null; level: number | null; hp: number; mh: number; down: boolean; me: boolean };

export type HudState = {
  status: Status;
  lang: string;
  meId: number | null;
  hostId: number | null;
  isHost: boolean;
  active: boolean;
  game: Game;
  party: Mate[];
  save: Save | null;
  cls: ClassId | null;
  hero: Hero | null;
  stats: Stats | null;
  hp: number;
  down: boolean;
  alone: boolean;
  skillWait: number;
  reviving: { name: string; share: number } | null;
  panel: Panel;
  toasts: readonly Toast[];
  feats: readonly Feat[];
  near: 'smith' | 'statue' | null;
  /** How many stand on the way out the count is for, of how many. */
  standing: { on: number; of: number; which: 'portal' | 'stairs' | 'up' } | null;
  boss: { hp: number; max: number } | null;
  exitOpen: boolean;
  starts: number[];
  start: number;
  touch: boolean;
  focused: boolean;
  hinted: boolean;
  fullscreen: boolean;
  canFullscreen: boolean;
};

export type HudHandlers = {
  logIn: () => void;
  retry: () => void;
  playHere: () => void;
  pick: (cls: ClassId) => void;
  open: (panel: Panel) => void;
  buyPotion: () => void;
  upgrade: (slot: Slot) => void;
  setStart: (floor: number) => void;
  toggleFullscreen: () => void;
  press: (button: Button, down: boolean) => void;
};

// Drawn here rather than taken from an icon set.
const EXPAND = html`<svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`;
const SHRINK = html`<svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>`;

const CLASS_GLYPH: Record<ClassId, TemplateResult> = {
  warrior: html`<svg viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M12 2l7 3v6c0 5-3.5 9-7 11-3.5-2-7-6-7-11V5l7-3z"/></svg>`,
  archer: html`<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 3c8 3 11 8 14 16M5 3l14 16M15 5h4v4"/></svg>`,
  healer: html`<svg viewBox="0 0 24 24" class="h-4 w-4" fill="currentColor" aria-hidden="true"><path d="M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z"/></svg>`,
};

function seconds(ms: number): number {
  return Math.max(1, Math.ceil(ms / 1000));
}

function placeLabel(state: HudState, t: Translate): string {
  if (state.game.phase !== 'floor') return t('camp');
  return state.game.floor % 5 === 0 ? t('bossFloor', state.game.floor) : t('floor', state.game.floor);
}

function bar(share: number, color: string, id: string, height = 'h-2.5'): TemplateResult {
  return html`
    <div class=${`relative w-full overflow-hidden rounded-full bg-black/45 ${height}`} id=${id}>
      <div class="absolute inset-y-0 left-0 rounded-full transition-[width] duration-200" style=${`width:${Math.round(Math.max(0, Math.min(1, share)) * 100)}%;background:${color}`}></div>
    </div>
  `;
}

function chips(state: HudState, t: Translate): TemplateResult | typeof nothing {
  if (state.status !== 'joined' || state.party.length === 0) return nothing;
  return html`
    <ul id="tm-party" class="order-last flex w-full gap-1 overflow-x-auto py-0.5 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">
      ${state.party.map((mate) => html`
        <li
          data-profile=${mate.profile.profile_id}
          class=${['flex shrink-0 items-center gap-1.5 rounded-full border bg-base-100/70 py-0.5 pl-0.5 pr-2 text-xs', mate.down ? 'border-error/60 opacity-70' : 'border-base-300'].join(' ')}
        >
          <img src=${mate.profile.profile_picture_url} alt="" referrerpolicy="no-referrer" class="h-5 w-5 rounded-full object-cover" />
          <span class=${['max-w-24 truncate', mate.me ? 'font-bold' : ''].join(' ')}>${mate.profile.username}</span>
          ${mate.cls
            ? html`<span class="flex items-center gap-0.5 opacity-80" style=${`color:hsl(${hueOf(mate.profile.profile_id)} 60% 55%)`} title=${t(mate.cls)}>${CLASS_GLYPH[mate.cls]}<span class="tabular-nums text-base-content">${mate.level}</span></span>`
            : nothing}
          ${mate.cls ? html`<span class="w-8">${bar(mate.hp / Math.max(1, mate.mh), mate.down ? '#888' : '#5ee07a', `tm-hp-${mate.profile.profile_id}`, 'h-1.5')}</span>` : nothing}
          ${mate.profile.profile_id === state.hostId ? html`<span class="opacity-50" title=${t('host')}>★</span>` : nothing}
        </li>
      `)}
    </ul>
  `;
}

/** The bar over the game. */
export function topBar(state: HudState, t: Translate, on: HudHandlers): TemplateResult {
  const playing = state.status === 'joined' && state.hero;
  return html`
    <div class="flex min-w-0 flex-1 items-center gap-2 sm:flex-none" id="tm-status">
      <span class="font-semibold" id="tm-place">${state.status === 'joining' ? t('joining') : playing ? placeLabel(state, t) : t('title')}</span>
    </div>
    ${chips(state, t)}
    <div class="ml-auto flex shrink-0 items-center gap-1">
      <button type="button" class="d-btn d-btn-ghost d-btn-sm" id="tm-heroes-toggle" @click=${() => on.open(state.panel === 'heroes' ? null : 'heroes')}>${t('heroes')}</button>
      ${state.hero
        ? html`<button type="button" class="d-btn d-btn-ghost d-btn-sm" id="tm-character-toggle" @click=${() => on.open(state.panel === 'character' ? null : 'character')}>${t('character')}</button>`
        : nothing}
      ${state.canFullscreen
        ? html`<button type="button" class="d-btn d-btn-ghost d-btn-sm d-btn-square" id="tm-fullscreen"
            title=${state.fullscreen ? t('exitFullscreen') : t('fullscreen')}
            aria-label=${state.fullscreen ? t('exitFullscreen') : t('fullscreen')}
            @click=${on.toggleFullscreen}>${state.fullscreen ? SHRINK : EXPAND}</button>`
        : nothing}
    </div>
  `;
}

function card(id: string, body: TemplateResult, wide = false): TemplateResult {
  return html`
    <div class=${`pointer-events-auto mx-3 max-h-[85%] overflow-y-auto rounded-2xl border border-base-300 bg-base-100/95 p-4 text-center shadow-xl backdrop-blur ${wide ? 'w-full max-w-lg' : 'max-w-sm'}`} id=${id} data-no-steer>
      ${body}
    </div>
  `;
}

function blocker(state: HudState, t: Translate, on: HudHandlers): TemplateResult | typeof nothing {
  switch (state.status) {
    case 'guest':
      return card('tm-guest', html`
        <p class="mb-3">${t('guestText')}</p>
        <button type="button" class="d-btn d-btn-primary d-btn-sm" id="tm-log-in" @click=${on.logIn}>${t('logIn')}</button>
      `);
    case 'not_a_member':
      return card('tm-not-member', html`<p>${t('notMember')}</p>`);
    case 'unavailable':
      return card('tm-unavailable', html`<p>${t('unavailable')}</p>`);
    case 'failed':
      return card('tm-failed', html`
        <p class="mb-3">${t('failed')}</p>
        <button type="button" class="d-btn d-btn-sm" id="tm-retry" @click=${on.retry}>${t('retry')}</button>
      `);
    default:
      break;
  }
  if (state.status === 'joined' && !state.active) {
    return card('tm-other-page', html`
      <p class="mb-3">${t('otherPage')}</p>
      <button type="button" class="d-btn d-btn-primary d-btn-sm" id="tm-play-here" @click=${on.playHere}>${t('playHere')}</button>
    `);
  }
  if (state.status === 'joined' && !state.save) return card('tm-loading', html`<p class="opacity-70">${t('loading')}</p>`);
  return nothing;
}

function picker(state: HudState, t: Translate, on: HudHandlers): TemplateResult {
  return card('tm-pick', html`
    <h2 class="mb-1 text-lg font-bold">${t('pickTitle')}</h2>
    <p class="mb-3 text-sm opacity-75">${t('pickText')}</p>
    <ul class="flex flex-col gap-2 text-left">
      ${CLASS_IDS.map((cls) => {
        const hero = state.save?.heroes[cls];
        const current = state.cls === cls;
        return html`
          <li>
            <button type="button" id=${`tm-pick-${cls}`} @click=${() => on.pick(cls)}
              class=${['flex w-full items-start gap-3 rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:border-primary hover:shadow', current ? 'border-primary bg-primary/10' : 'border-base-300 bg-base-200/40'].join(' ')}>
              <span class="mt-0.5 rounded-lg bg-base-300/70 p-1.5">${CLASS_GLYPH[cls]}</span>
              <span class="min-w-0 flex-1">
                <span class="flex items-center justify-between gap-2">
                  <span class="font-semibold">${t(cls)}</span>
                  <span class="text-xs opacity-70">${hero ? t('levelShort', hero.lvl) : t('newHero')}</span>
                </span>
                <span class="block text-xs opacity-75">${t(`${cls}Text` as const)}</span>
              </span>
            </button>
          </li>
        `;
      })}
    </ul>
    ${state.cls ? html`<button type="button" class="d-btn d-btn-ghost d-btn-sm mt-3" id="tm-pick-close" @click=${() => on.open(null)}>${t('close')}</button>` : nothing}
  `);
}

export function itemName(slot: Slot, item: Item | null, cls: ClassId, t: Translate): string {
  const noun = slot === 'w' ? t(`weapon_${cls}` as const) : slot === 'a' ? t(`armor_${cls}` as const) : t('charm');
  if (!item) return `${noun}: ${t('nothing')}`;
  return `${noun} ${'★'.repeat(item.q + 1)} ${t('itemLevel', item.l)}`;
}

function statOf(slot: Slot, item: Item | null, t: Translate): string {
  const value = power(slot, item);
  return slot === 'w' ? t('statWeapon', value) : slot === 'a' ? t('statArmor', value) : t('statCharm', value);
}

function gearRow(slot: Slot, hero: Hero, cls: ClassId, t: Translate, action?: TemplateResult): TemplateResult {
  const item = hero.eq[slot];
  return html`
    <li class="flex items-center gap-2 rounded-xl bg-base-200/50 px-3 py-2 text-left text-sm">
      <span class="h-3 w-3 shrink-0 rounded-full" style=${`background:${item ? QUALITY_COLORS[item.q] : 'transparent'};border:1px solid currentColor`}></span>
      <span class="min-w-0 flex-1">
        <span class="block truncate font-medium">${itemName(slot, item, cls, t)}</span>
        <span class="block text-xs opacity-70">${statOf(slot, item, t)}</span>
      </span>
      ${action ?? nothing}
    </li>
  `;
}

function smith(state: HudState, t: Translate, on: HudHandlers): TemplateResult | typeof nothing {
  const { hero, cls } = state;
  if (!hero || !cls) return nothing;
  const potion = potionPrice(hero.lvl);
  return card('tm-smith', html`
    <div class="mb-2 flex items-center justify-between">
      <h2 class="text-lg font-bold">${t('smith')}</h2>
      <span class="rounded-full bg-warning/20 px-2 py-0.5 text-sm font-semibold tabular-nums text-warning" id="tm-smith-gold">${hero.gold} ✦</span>
    </div>
    <p class="mb-3 text-left text-sm opacity-75">${t('smithText')}</p>
    <div class="mb-3 flex items-center justify-between gap-2 rounded-xl bg-base-200/50 px-3 py-2 text-sm">
      <span>${t('potionsCarried', hero.pot, MAX_POTIONS)}</span>
      <button type="button" class="d-btn d-btn-sm d-btn-primary" id="tm-buy-potion"
        ?disabled=${hero.gold < potion || hero.pot >= MAX_POTIONS} @click=${on.buyPotion}>${t('buyPotion')} · ${t('price', potion)}</button>
    </div>
    <ul class="flex flex-col gap-2">
      ${(['w', 'a', 'c'] as const).map((slot) => {
        const item = hero.eq[slot];
        const price = upgradePrice(item);
        const capped = (item?.l ?? 0) >= upgradeCap(hero.lvl);
        return gearRow(slot, hero, cls, t, capped
          ? html`<span class="text-xs opacity-60">${t('upgradeMax')}</span>`
          : html`<button type="button" class="d-btn d-btn-sm" id=${`tm-upgrade-${slot}`} ?disabled=${hero.gold < price} @click=${() => on.upgrade(slot)}>${t('upgrade')} · ${t('price', price)}</button>`);
      })}
    </ul>
    <button type="button" class="d-btn d-btn-ghost d-btn-sm mt-3" id="tm-smith-close" @click=${() => on.open(null)}>${t('close')}</button>
  `, true);
}

function character(state: HudState, t: Translate, on: HudHandlers): TemplateResult | typeof nothing {
  const { hero, cls, stats } = state;
  if (!hero || !cls || !stats) return nothing;
  const rows: [string, string | number][] = [
    [t('statLife'), stats.maxHp],
    [t('statDamage'), stats.dmg],
    [t('statArmorShort'), Math.round(stats.cut * 100) + '%'],
    [t('statKills'), hero.kills],
    [t('statBosses'), hero.bosses],
    [t('statBest'), hero.best > 0 ? t('featFloor', hero.best) : '—'],
    [t('statStart'), t('featFloor', hero.cp)],
  ];
  const inCamp = state.game.phase === 'camp';
  return card('tm-character', html`
    <div class="mb-1 flex items-center justify-between gap-2">
      <h2 class="flex items-center gap-2 text-lg font-bold">${CLASS_GLYPH[cls]} ${t(cls)}</h2>
      <span class="text-sm font-semibold">${t('level', hero.lvl)}</span>
    </div>
    <div class="mb-3 text-left text-xs opacity-75">
      ${t('experience')} ${hero.xp} / ${xpToNext(hero.lvl)}
      ${bar(hero.xp / xpToNext(hero.lvl), '#9fd0ff', 'tm-character-xp', 'h-1.5')}
    </div>
    <dl class="mb-3 grid grid-cols-2 gap-x-4 gap-y-1 text-left text-sm">
      ${rows.map(([label, value]) => html`<dt class="opacity-70">${label}</dt><dd class="text-right font-medium tabular-nums">${value}</dd>`)}
    </dl>
    <h3 class="mb-1 text-left text-sm font-semibold">${t('gear')}</h3>
    <ul class="flex flex-col gap-2">${(['w', 'a', 'c'] as const).map((slot) => gearRow(slot, hero, cls, t))}</ul>
    <div class="mt-3 flex flex-wrap items-center justify-center gap-2">
      ${inCamp
        ? html`<button type="button" class="d-btn d-btn-sm" id="tm-change-class" @click=${() => on.open('pick')}>${t('changeClass')}</button>`
        : html`<span class="text-xs opacity-60">${t('classInCamp')}</span>`}
      <button type="button" class="d-btn d-btn-ghost d-btn-sm" id="tm-character-close" @click=${() => on.open(null)}>${t('close')}</button>
    </div>
  `, true);
}

function heroes(state: HudState, t: Translate, on: HudHandlers): TemplateResult {
  const best = deepest(state.feats);
  const beaten = guardians(state.feats);
  return card('tm-heroes', html`
    <h2 class="mb-3 text-lg font-bold">${t('heroesTitle')}</h2>
    <h3 class="mb-1 text-left text-sm font-semibold">${t('deepest')}</h3>
    ${best.length === 0
      ? html`<p class="mb-3 text-left text-sm opacity-70">${t('noFeats')}</p>`
      : html`<ol class="mb-3 flex flex-col gap-1 text-left text-sm" id="tm-deepest">
          ${best.map((row, i) => html`
            <li class=${['flex items-center justify-between gap-3', row.profile_id === state.meId ? 'font-bold' : ''].join(' ')}>
              <span class="flex min-w-0 items-center gap-1.5 truncate">${i + 1}. ${CLASS_GLYPH[row.klasa]} ${row.username}</span>
              <span class="shrink-0 tabular-nums opacity-80">${t('featFloor', row.sprat)} · ${t('levelShort', row.nivo)}</span>
            </li>`)}
        </ol>`}
    <h3 class="mb-1 text-left text-sm font-semibold">${t('guardians')}</h3>
    ${beaten.length === 0
      ? html`<p class="text-left text-sm opacity-70">${t('noGuardians')}</p>`
      : html`<ul class="flex flex-col gap-1.5 text-left text-sm" id="tm-guardians">
          ${beaten.map((feat) => html`
            <li data-feat=${feat.id}>
              <span class="font-medium">${t('guardianFloor', feat.sprat)}:</span>
              <span class="opacity-80">${(feat.ekipa ?? []).map((m) => m.username).join(', ')}</span>
            </li>`)}
        </ul>`}
    <button type="button" class="d-btn d-btn-ghost d-btn-sm mt-3" id="tm-heroes-close" @click=${() => on.open(null)}>${t('close')}</button>
  `, true);
}

/** The line at the top: what is happening, or what to do next. */
function banner(state: HudState, t: Translate, on: HudHandlers): TemplateResult | typeof nothing {
  if (state.status !== 'joined' || !state.active || !state.hero || state.panel) return nothing;
  const game = state.game;
  let text: string | TemplateResult | null = null;
  let strong = false;

  if (game.phase === 'wipe') [text, strong] = [t('wipe'), true];
  else if (state.down) text = state.alone ? t('youFellAlone') : t('youFell', 'E');
  else if (state.reviving) text = t('reviving', state.reviving.name);
  else if (game.countFor === COUNT_DESCEND) [text, strong] = [t('countDescend', seconds(game.count)), true];
  else if (game.countFor === COUNT_STAIRS) [text, strong] = [t('countStairs', game.floor + 1, seconds(game.count)), true];
  else if (game.countFor === COUNT_UP) [text, strong] = [t('countUp', seconds(game.count)), true];
  else if (state.standing && state.standing.on > 0) {
    const key = state.standing.which === 'portal' ? 'onPortal' : state.standing.which === 'stairs' ? 'onStairs' : 'onUp';
    text = t(key, state.standing.on, state.standing.of);
  } else if (state.near === 'smith') text = t('nearSmith', 'E');
  else if (state.near === 'statue') text = t('nearStatue', 'E');
  else if (!state.hinted) text = state.touch ? t('hintTouch') : state.focused ? t('hintKeys', 'WASD', 'Q', 'E') : t('hintClick');
  else if (!state.focused && !state.touch && matchMedia('(pointer: fine)').matches) text = t('hintClick');
  else if (game.phase === 'camp') text = t('hintCamp');
  else if (!state.exitOpen) text = t('hintBoss');
  // Until the hero has once gone down the stairs, the floor says where to go.
  else if ((state.hero?.best ?? 0) < 2) text = t('hintFloor');

  const start =
    game.phase === 'camp' && state.starts.length > 1
      ? state.isHost
        ? html`<label class="pointer-events-auto mt-1 flex items-center justify-center gap-2 text-xs" data-no-steer>
            <span class="opacity-75">${t('startFrom')}</span>
            <select class="d-select d-select-xs w-auto" id="tm-start" @change=${(event: Event) => on.setStart(Number((event.target as HTMLSelectElement).value))}>
              ${state.starts.map((floor) => html`<option value=${floor} ?selected=${floor === state.start}>${floor === 1 ? t('startTop') : t('startFloor', floor)}</option>`)}
            </select>
          </label>`
        : html`<p class="mt-0.5 text-xs opacity-70">${t('hostPicks', state.start)}</p>`
      : nothing;

  if (!text && start === nothing) return nothing;
  return html`
    <div class="pointer-events-none absolute inset-x-3 top-2 flex justify-center" id="tm-banner">
      <div class=${['max-w-md rounded-xl px-3 py-1.5 text-center text-sm shadow backdrop-blur', strong ? 'bg-base-100/95 font-semibold' : 'bg-base-100/80'].join(' ')}>
        ${text ? html`<p id="tm-banner-text">${text}</p>` : nothing}
        ${start}
      </div>
    </div>
  `;
}

function bossBar(state: HudState, t: Translate): TemplateResult | typeof nothing {
  if (!state.boss || state.status !== 'joined') return nothing;
  return html`
    <div class="pointer-events-none absolute inset-x-0 top-14 flex justify-center px-6" id="tm-boss">
      <div class="w-full max-w-sm">
        <p class="mb-0.5 text-center text-xs font-semibold tracking-wide text-white drop-shadow">${t('bossName')}</p>
        ${bar(state.boss.hp / state.boss.max, 'linear-gradient(90deg,#ff5d5d,#ffab45)', 'tm-boss-hp', 'h-2')}
      </div>
    </div>
  `;
}

function vitals(state: HudState, t: Translate): TemplateResult | typeof nothing {
  const { hero, stats, cls } = state;
  if (!hero || !stats || !cls || state.status !== 'joined' || !state.active) return nothing;
  const skill = t(`skill_${cls}` as const);
  return html`
    <div class="pointer-events-none absolute bottom-2 left-2 w-52 max-w-[48%] rounded-xl bg-black/45 p-2 text-white shadow backdrop-blur-sm" id="tm-vitals">
      <div class="mb-1 flex items-center justify-between text-xs">
        <span class="font-semibold">${t('level', hero.lvl)}</span>
        <span class="tabular-nums" id="tm-hp-text">${Math.round(state.hp)} / ${stats.maxHp}</span>
      </div>
      ${bar(state.hp / stats.maxHp, state.down ? '#888' : 'linear-gradient(90deg,#3ecf65,#8cf0a0)', 'tm-hp')}
      <div class="mt-1">${bar(hero.xp / xpToNext(hero.lvl), '#8fc5ff', 'tm-xp', 'h-1')}</div>
      <div class="mt-1.5 flex items-center justify-between gap-2 text-xs">
        <span class="tabular-nums text-amber-300" id="tm-gold" title=${t('gold')}>✦ ${hero.gold}</span>
        <span class="tabular-nums text-rose-300" id="tm-potions" title=${t('potions')}>♥ ${hero.pot}</span>
        <span class=${['truncate', state.skillWait > 0 ? 'opacity-50' : 'text-sky-200'].join(' ')} id="tm-skill">${skill}${state.skillWait > 0 ? html` · ${Math.ceil((state.skillWait * CLASSES[cls].skillMs) / 1000)}` : nothing}</span>
      </div>
    </div>
  `;
}

function touchButtons(state: HudState, t: Translate, on: HudHandlers): TemplateResult | typeof nothing {
  if (!state.touch || !state.hero || !state.cls || state.status !== 'joined' || !state.active || state.panel) return nothing;
  const hold = (button: Button) => ({
    down: (event: PointerEvent) => {
      event.preventDefault();
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      on.press(button, true);
    },
    up: () => on.press(button, false),
  });
  const attack = hold('attack');
  const act = hold('act');
  const skill = hold('skill');
  const potion = hold('potion');
  const round = 'pointer-events-auto flex select-none items-center justify-center rounded-full border border-white/25 text-white shadow-lg backdrop-blur-sm active:scale-95 transition';
  return html`
    <div class="pointer-events-none absolute bottom-3 right-3 grid grid-cols-2 items-end gap-2" id="tm-touch" data-no-steer>
      <button type="button" class=${`${round} h-12 w-12 bg-sky-600/60 text-[10px] ${state.skillWait > 0 ? 'opacity-50' : ''}`} id="tm-touch-skill"
        @pointerdown=${skill.down} @pointerup=${skill.up} @pointercancel=${skill.up}>${t(`skill_${state.cls}` as const)}</button>
      <button type="button" class=${`${round} h-12 w-12 bg-rose-600/60 text-xs`} id="tm-touch-potion"
        @pointerdown=${potion.down} @pointerup=${potion.up} @pointercancel=${potion.up}>♥ ${state.hero.pot}</button>
      <button type="button" class=${`${round} h-12 w-12 bg-emerald-600/60 text-[10px]`} id="tm-touch-act"
        @pointerdown=${act.down} @pointerup=${act.up} @pointercancel=${act.up}>${t('act')}</button>
      <button type="button" class=${`${round} h-16 w-16 bg-amber-600/70 text-xs font-semibold`} id="tm-touch-attack"
        @pointerdown=${attack.down} @pointerup=${attack.up} @pointercancel=${attack.up}>${t('attack')}</button>
    </div>
  `;
}

function toasts(state: HudState): TemplateResult | typeof nothing {
  if (state.toasts.length === 0) return nothing;
  const tone: Record<Toast['tone'], string> = {
    gold: 'text-amber-200',
    item: 'text-sky-200',
    level: 'text-yellow-200 font-bold',
    info: 'text-white',
    warn: 'text-rose-200',
  };
  return html`
    <ul class="pointer-events-none absolute bottom-28 left-2 flex max-w-[60%] flex-col gap-1" id="tm-toasts">
      ${state.toasts.map((toast) => html`<li class=${`tm-toast w-fit rounded-lg bg-black/55 px-2 py-1 text-xs shadow backdrop-blur-sm ${tone[toast.tone]}`} data-toast=${toast.id}>${toast.text}</li>`)}
    </ul>
  `;
}

/** What lies over the game. */
export function overlay(state: HudState, t: Translate, on: HudHandlers): TemplateResult {
  const front = blocker(state, t, on);
  let panel: TemplateResult | typeof nothing = nothing;
  if (front === nothing) {
    if (state.status === 'joined' && state.save && (!state.cls || state.panel === 'pick')) panel = picker(state, t, on);
    else if (state.panel === 'smith') panel = smith(state, t, on);
    else if (state.panel === 'character') panel = character(state, t, on);
  }
  if (state.panel === 'heroes') panel = heroes(state, t, on);

  return html`
    ${bossBar(state, t)}
    ${banner(state, t, on)}
    ${vitals(state, t)}
    ${toasts(state)}
    ${touchButtons(state, t, on)}
    ${front !== nothing || panel !== nothing
      ? html`<div class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25" id="tm-cards">${front !== nothing ? front : panel}</div>`
      : nothing}
  `;
}
