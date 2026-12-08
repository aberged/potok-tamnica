import './dev-theme.css';
import type { BotView, DevActions, GameOptions, Snapshot } from './app';
import { centerOf, downhill, flowField, lineOfSight, onRect, TILE, type Level } from './dungeon';
import { distance, type Point } from './geometry';
import { CLASSES } from './hero';
import { KINDS } from './monsters';
import { NO_INPUT, type Input } from './player';

// Dev only (main.ts imports it in its DEV block). The live room of the dev
// mock is this browser's tabs: open `/`, `/?viewer=member` and
// `/?viewer=reader` side by side for three players.
// - `?lang=en` or `?lang=sr-Cyrl` tries a language;
// - `?bot=1` lets the tab play by itself: it fights what it sees, picks up
//   the fallen and walks to the way down, so one person can try a party
//   (`window.tamnicaBot = true / false` turns it on and off);
// - `?class=warrior|archer|healer` picks the hero at once (for checks);
// - `window.tamnicaDebug()` shows what the page knows, `window.tamnicaDev`
//   does a few things a check needs.

declare global {
  interface Window {
    tamnicaDebug?: () => Snapshot;
    tamnicaDev?: DevActions;
    /** Dev: turns the bot on and off (`?bot=1` starts it on). */
    tamnicaBot?: boolean;
  }
}

/** The way to a tile, per level: computed once (a few hundred kept). */
const ways = new WeakMap<Level, Map<string, Uint16Array>>();

function wayTo(level: Level, to: Point): Uint16Array {
  let byLevel = ways.get(level);
  if (!byLevel) {
    byLevel = new Map();
    ways.set(level, byLevel);
  }
  const tx = Math.floor(to.x / TILE);
  const ty = Math.floor(to.y / TILE);
  const key = `${tx},${ty}`;
  let field = byLevel.get(key);
  if (!field) {
    if (byLevel.size > 300) byLevel.clear();
    field = flowField(level, [{ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE }]);
    byLevel.set(key, field);
  }
  return field;
}

/** Which way to walk to a point: straight when it is in sight, else along the corridors. */
function walkTo(level: Level, from: Point, to: Point): Point {
  if (lineOfSight(level, from, to)) return toward(from, to);
  return toward(from, downhill(level, wayTo(level, to), from) ?? to);
}

function toward(from: Point, to: Point, speed = 1): Point {
  const d = distance(from, to) || 1;
  return { x: ((to.x - from.x) / d) * speed, y: ((to.y - from.y) / d) * speed };
}

let wander: Point = { x: 0, y: 0 };
let wanderAt = 0;

/** Plays like a careful person: fights what it sees, helps the fallen, then heads down. */
function bot(view: BotView): Input {
  const { world, player, others, game } = view;
  const level = world.level;
  if (player.down) return NO_INPUT;
  const now = performance.now();
  if (now - wanderAt > 900) {
    wander = { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1 };
    wanderAt = now;
  }
  const potion = player.hp < player.stats.maxHp * 0.35 && player.hero.pot > 0;

  const place = game.phase === 'floor' ? { r: game.run, f: game.floor } : { r: '', f: 0 };
  const fallen = others.find((o) => !o.mine && o.state.s === 1 && o.state.r === place.r && o.state.f === place.f);
  if (fallen) {
    const d = distance(player.body, fallen.body);
    if (d < 36) return { ...NO_INPUT, act: true, potion };
    return { ...NO_INPUT, move: walkTo(level, player.body, fallen.body), potion };
  }

  if (level.kind === 'floor') {
    const reach = CLASSES[player.cls].attack === 'swing' ? 300 : 320;
    let target: { x: number; y: number; r: number } | null = null;
    let best = Infinity;
    for (const m of world.targets()) {
      const d = distance(m, player.body);
      if (d < reach && d < best && lineOfSight(level, player.body, m)) {
        best = d;
        target = { x: m.x, y: m.y, r: KINDS[m.kind].radius };
      }
    }
    if (target) {
      const angle = Math.atan2(target.y - player.body.y, target.x - player.body.x);
      const d = best;
      let move: Point;
      if (player.cls === 'warrior') move = d > target.r + 26 ? toward(player.body, target) : { x: wander.x * 0.3, y: wander.y * 0.3 };
      else if (d < 140) move = toward(target, player.body);
      else if (d > 240) move = toward(player.body, target, 0.7);
      else move = { x: -Math.sin(angle) * 0.5 + wander.x * 0.2, y: Math.cos(angle) * 0.5 + wander.y * 0.2 };
      const crowd = world.targets().filter((m) => distance(m, player.body) < 180).length;
      const skill = player.skillCd <= 0 && (crowd >= 2 || target.r > 20 || player.hp < player.stats.maxHp * 0.6);
      return { move, aim: angle, attack: d < (player.cls === 'warrior' ? target.r + 50 : 360), skill, potion, act: false };
    }
  }

  // Nothing to fight: to the way down (or the way up, if it is all that is left).
  const exit = level.exit;
  if (!exit) return NO_INPUT;
  if (onRect(exit, player.body, -4)) return { ...NO_INPUT, potion };
  const step = walkTo(level, player.body, centerOf(exit));
  return { ...NO_INPUT, move: { x: step.x + wander.x * 0.15, y: step.y + wander.y * 0.15 }, potion };
}

export function devOptions(): GameOptions {
  const params = new URLSearchParams(location.search);
  const lang = params.get('lang');
  if (lang) document.documentElement.lang = lang;
  const cls = params.get('class');

  window.tamnicaBot = Boolean(params.get('bot'));

  return {
    bot: (view) => (window.tamnicaBot ? bot(view) : null),
    expose: (snapshot, act) => {
      window.tamnicaDebug = snapshot;
      window.tamnicaDev = act;
      if (cls === 'warrior' || cls === 'archer' || cls === 'healer') {
        const wait = setInterval(() => {
          const now = snapshot();
          if (now.status !== 'joined' || now.cls === cls) return;
          act.pick(cls);
          clearInterval(wait);
        }, 200);
      }
    },
  };
}
