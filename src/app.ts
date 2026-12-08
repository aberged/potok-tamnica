// The game on the page: one loop moves this page's player, lets the host run
// the monsters, lets the room decide and send, and draws; the HUD follows.
// The character lives in the player's personal memory between plays.

import { html, render } from 'lit-html';
import { Room, type JoinResult, type Other } from './net';
import { World } from './world';
import { NO_INPUT, Player, REVIVE_MS, type Input, type Mate as PlayerMate } from './player';
import { Renderer, type HeroView } from './render';
import { Controls } from './input';
import { overlay, topBar, itemName, type HudHandlers, type HudState, type Mate, type Panel, type Status, type Toast } from './hud';
import { translator } from './i18n';
import { BOSS_EVERY, collide, centerOf, onRect, TILE, type Level, type Rect } from './dungeon';
import { distance, type Point } from './geometry';
import { shot } from './combat';
import { hueOf } from './paint';
import { KINDS, xpFor, type Monster } from './monsters';
import { rollDrops, type Drop } from './loot';
import { commonStart, startFloor, type Game, type Member } from './game';
import {
  CLASSES,
  MAX_POTIONS,
  PLAYER_RADIUS,
  SAVE_KEY,
  addXp,
  better,
  newHero,
  potionPrice,
  readSave,
  sellValue,
  upgradeCap,
  upgradePrice,
  type ClassId,
  type Hero,
  type Save,
  type Slot,
} from './hero';
import { FEAT_KIND, followFeats, saveFeat, type Feat, type PartyMember } from './feats';

/** The world moves in steps of a 60th of a second, however fast the screen draws. */
const STEP_MS = 1000 / 60;
/** The HUD needs no more than this. */
const HUD_EVERY_MS = 200;
/** The character is kept at most this often while it changes, and at once on what matters. */
const SAVE_EVERY_MS = 10_000;
const TOAST_MS = 3_500;
/** Near enough to the smith or the statue to open them. */
const NEAR = TILE * 1.6;

export type BotView = { world: World; player: Player; others: readonly Other[]; game: Game; meId: number | null };

export type Snapshot = {
  status: Status;
  meId: number | null;
  active: boolean;
  host: number | null;
  deciding: boolean;
  game: Game;
  place: { kind: Level['kind']; floor: number };
  cls: ClassId | null;
  hero: Hero | null;
  hp: number;
  down: boolean;
  at: Point | null;
  monsters: number;
  awake: number;
  dead: number;
  /** The awake monsters: id, x, y. */
  mons: [number, number, number][];
  others: { id: number; x: number; y: number; f: number; s: number; hp: number }[];
  sent: { p: number; m: number; g: number };
  feats: number;
  panel: Panel;
};

export type GameOptions = {
  /** Dev: the page plays by itself (null: the keys play). */
  bot?: (view: BotView) => Input | null;
  /** Dev: hands out a look inside, for checks. */
  expose?: (snapshot: () => Snapshot, act: DevActions) => void;
};

export type DevActions = { pick: (cls: ClassId) => void; open: (panel: Panel) => void; hurt: (damage: number) => void };

export function startGame(root: HTMLElement, options: GameOptions = {}) {
  const lang = document.documentElement.lang;
  const t = translator(lang);
  const room = new Room();
  const world = new World();
  const listen = potok.eventListenerOptions;
  const signal = potok.abortController.signal;

  let status: Status = 'joining';
  let save: Save | null = null;
  let player: Player | null = null;
  let panel: Panel = null;
  let feats: Feat[] = [];
  let toasts: (Toast & { at: number })[] = [];
  let toastId = 0;
  let hinted = false;
  let others: Other[] = [];
  let dirty = false;
  let savedAt = -Infinity;
  let saving = false;
  let warnedSave = false;

  render(
    html`
      <div class="tm-game flex flex-col" id="tm-game">
        <header class="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5" id="tm-bar"></header>
        <div class="tm-stage relative min-h-0 flex-1 overflow-hidden rounded-t-3xl sm:mx-2 sm:mb-2 sm:rounded-3xl" id="tm-stage">
          <canvas class="absolute left-0 top-0 block" id="tm-canvas"></canvas>
          <div class="pointer-events-none absolute left-0 top-0 hidden" id="tm-stick">
            <div class="absolute -ml-11 -mt-11 h-22 w-22 rounded-full border border-white/20 bg-white/10"></div>
            <div class="absolute -ml-5 -mt-5 h-10 w-10 rounded-full bg-white/60 shadow" id="tm-knob"></div>
          </div>
          <div class="pointer-events-none absolute inset-0" id="tm-layer"></div>
        </div>
      </div>
    `,
    root,
  );

  const gameEl = root.querySelector<HTMLElement>('#tm-game')!;
  const barRoot = root.querySelector<HTMLElement>('#tm-bar')!;
  const stage = root.querySelector<HTMLElement>('#tm-stage')!;
  const layerRoot = root.querySelector<HTMLElement>('#tm-layer')!;
  const canvas = root.querySelector<HTMLCanvasElement>('#tm-canvas')!;
  const stick = root.querySelector<HTMLElement>('#tm-stick')!;
  const knob = root.querySelector<HTMLElement>('#tm-knob')!;
  const renderer = new Renderer(canvas);
  const controls = new Controls(stage);

  const fit = () => renderer.fit(stage.clientWidth, stage.clientHeight);
  new ResizeObserver(fit).observe(stage);
  fit();

  world.enter(room.game);
  room.collide = (body) => collide(world.level, body, PLAYER_RADIUS);
  room.snapshot = () => world.snapshot();

  // --- Toasts

  function toast(text: string, tone: Toast['tone']) {
    const now = performance.now();
    toasts = [...toasts.filter((item) => now - item.at < TOAST_MS), { id: ++toastId, text, tone, at: now }].slice(-5);
    drawHud();
  }

  // --- The character

  function keep(now = false) {
    if (!player || !save) return;
    save.heroes[player.cls] = player.hero;
    save.cur = player.cls;
    dirty = true;
    if (now) void flushSave(true);
  }

  async function flushSave(force: boolean) {
    if (!dirty || !save || status === 'guest') return;
    // A forced write goes out even while another is on its way: the page may
    // be going away, and the newest write is the one that stays.
    if (!force && (saving || performance.now() - savedAt < SAVE_EVERY_MS)) return;
    saving = true;
    dirty = false;
    savedAt = performance.now();
    const reply = await window.potok.setPersonal(SAVE_KEY, save);
    saving = false;
    if (!reply.ok) {
      dirty = true;
      if (!warnedSave) {
        warnedSave = true;
        toast(t('saveFailed'), 'warn');
      }
      console.warn('tamnica: the hero was not kept', reply.error);
    }
  }

  function setHero(hero: Hero, now = false) {
    if (!player) return;
    player.setHero(hero);
    keep(now);
  }

  function myIndex(): number {
    const index = room.players().indexOf(room.meId ?? -1);
    return Math.max(0, index);
  }

  function choose(cls: ClassId) {
    if (!save) return;
    if (player && player.cls === cls) {
      panel = null;
      drawHud();
      return;
    }
    if (player && room.game.phase !== 'camp') return;
    if (player) save.heroes[player.cls] = player.hero;
    const hero = save.heroes[cls] ?? newHero();
    save.heroes[cls] = hero;
    save.cur = cls;
    player = new Player(cls, hero);
    player.onChanged = () => keep();
    player.respawn(world.level, myIndex(), true);
    panel = null;
    keep(true);
    drawHud();
  }

  async function load() {
    const reply = await window.potok.getPersonal(SAVE_KEY);
    save = readSave(reply.ok ? reply.value : null);
    if (save.cur && !player) choose(save.cur);
    drawHud();
  }

  // --- What happens in the world

  world.me = {
    id: null,
    at: () => player?.body ?? world.level.start,
    alive: () => !!player && !player.down && status === 'joined' && room.active,
  };

  world.onHurt = (damage) => {
    if (!player) return;
    const taken = player.takeDamage(damage);
    if (taken > 0) world.number(player.body.x, player.body.y - 20, `-${taken}`, 'hurt');
    if (player.down) drawHud();
  };

  world.onHits = (hits) => {
    if (!player || room.meId === null) return;
    if (room.deciding()) world.hostHits(room.meId, hits);
    else for (const [id, damage] of hits) player.events.push(['h', id, Math.round(damage)]);
  };

  world.onKill = (monster: Monster) => {
    const game = room.game;
    if (!player || room.meId === null || game.phase !== 'floor' || status !== 'joined' || !room.active) return;
    let hero: Hero = { ...player.hero, kills: player.hero.kills + 1 };
    const grown = addXp(hero, xpFor(monster.kind, game.floor));
    hero = grown.hero;
    if (grown.gained > 0) {
      toast(t('levelUp', hero.lvl), 'level');
      world.fx.push({ kind: 'level', x: player.body.x, y: player.body.y, t: 0, life: 900 });
    }
    if (monster.kind === 'guardian') {
      hero = { ...hero, bosses: hero.bosses + 1 };
      const next = game.floor + 1;
      if (next > hero.cp && game.floor % BOSS_EVERY === 0) {
        hero = { ...hero, cp: next };
        toast(t('checkpoint', next), 'info');
      }
      if (room.isHost()) void saveFeat({ kind: FEAT_KIND, sta: 'cuvar', run: game.run, sprat: game.floor, klasa: player.cls, nivo: hero.lvl, ekipa: party(game) });
    }
    setHero(hero, grown.gained > 0 || monster.kind === 'guardian');
    world.drop(monster, rollDrops(game.run, game.floor, monster.id, monster.kind, room.meId));
  };

  /** Everyone on this floor, for the guardian's feat. */
  function party(game: Game): PartyMember[] {
    const members: PartyMember[] = [];
    for (const profile of room.profiles) {
      if (profile.profile_id === room.meId && player) {
        members.push({ profile_id: profile.profile_id, username: profile.username, klasa: player.cls, nivo: player.hero.lvl });
        continue;
      }
      const other = others.find((o) => o.profile.profile_id === profile.profile_id);
      if (other && other.state.r === game.run && other.state.f === game.floor) {
        members.push({ profile_id: profile.profile_id, username: profile.username, klasa: other.state.c, nivo: other.state.l });
      }
    }
    return members.slice(0, 12);
  }

  function take(drop: Drop) {
    if (!player) return;
    const hero = { ...player.hero, eq: { ...player.hero.eq } };
    switch (drop.kind) {
      case 'gold':
        hero.gold += drop.n;
        world.number(player.body.x, player.body.y - 24, t('gotGold', drop.n), 'gold');
        break;
      case 'potion':
        if (hero.pot < MAX_POTIONS) {
          hero.pot += 1;
          toast(t('gotPotion'), 'item');
        } else {
          hero.gold += 10;
          toast(t('potionsFull', 10), 'gold');
        }
        break;
      case 'item': {
        const name = itemName(drop.slot, drop.item, player.cls, t);
        if (better(drop.slot, drop.item, hero.eq[drop.slot])) {
          hero.eq[drop.slot] = drop.item;
          toast(t('equipped', name), 'item');
        } else {
          const gold = sellValue(drop.item);
          hero.gold += gold;
          toast(t('sold', name, gold), 'gold');
        }
        break;
      }
    }
    setHero(hero, drop.kind === 'item');
  }

  // --- The room

  room.onSnap = (message) => world.applySnap(message);

  room.onPlayer = (from, message, mine) => {
    const place = world.place;
    const here = place && message.r === (place.phase === 'floor' ? place.run : '') && message.f === (place.phase === 'floor' ? place.floor : 0);
    for (const event of message.ev) {
      switch (event[0]) {
        case 'h':
          if (!mine && here && room.deciding()) world.hostHits(from, [[event[1], event[2]]]);
          break;
        case 's': {
          if (!here) break;
          const cls = event[1] === 0 ? CLASSES.archer : CLASSES.healer;
          world.fire(shot({ x: event[2], y: event[3] }, event[4] / 1000, cls.shotSpeed, cls.reach, event[1] === 0 ? 'arrow' : 'fire', 'shown', 0, cls.splash));
          break;
        }
        case 'w':
          if (here) world.fx.push({ kind: 'swing', x: message.x, y: message.y, angle: event[1] / 1000, r: CLASSES.warrior.reach, t: 0, life: 200 });
          break;
        case 'x':
          if (!here) break;
          world.fx.push({ kind: 'ring', x: message.x, y: message.y, t: 0, life: 600, r: event[2] });
          if (player && !mine && !player.down && distance(player.body, message) <= event[2] + PLAYER_RADIUS) {
            const healed = player.heal((player.stats.maxHp * event[1]) / 100);
            if (healed > 0) world.number(player.body.x, player.body.y - 18, `+${healed}`, 'heal');
          }
          break;
        case 'r':
          if (player && event[1] === room.meId && player.down && here) {
            player.revive();
            drawHud();
          }
          break;
      }
    }
  };

  room.onGame = (game) => {
    if (!world.enter(game)) return;
    // A new place: everyone comes in at the start, a fallen player standing again.
    if (player) {
      player.respawn(world.level, myIndex(), game.phase === 'camp');
      player.events = [];
      if (game.phase === 'floor' && game.floor > player.hero.best) {
        const best = game.floor;
        setHero({ ...player.hero, best }, true);
        if (best >= 2) {
          toast(t('newBest', best), 'info');
          void saveFeat({ kind: FEAT_KIND, sta: 'sprat', run: game.run, sprat: best, klasa: player.cls, nivo: player.hero.lvl });
        }
      } else {
        keep(game.phase === 'camp');
      }
    }
    if (panel === 'smith') panel = null;
    drawHud();
  };

  room.onChange = () => {
    world.me.id = room.meId;
    drawHud();
  };

  function joined(result: JoinResult) {
    status = result;
    world.me.id = room.meId;
    if (result === 'joined' && !save) void load();
    drawHud();
  }

  // A page not on screen is out of the room (Room.leave); it joins when shown.
  if (document.hidden) {
    void window.potok.getCurrentProfile().then((profile) => {
      if (!profile) joined('guest');
    });
  } else {
    void room.join().then(joined);
  }
  document.addEventListener('visibilitychange', () => {
    controls.release();
    if (document.hidden) {
      void flushSave(true);
      return room.leave();
    }
    if (status === 'guest') return;
    void (room.meId === null ? room.join() : room.rejoin()).then(joined);
  }, listen);
  window.addEventListener('pagehide', () => void flushSave(true), listen);

  const stopFeats = followFeats((list) => {
    feats = list;
    drawHud();
  });
  signal.addEventListener('abort', stopFeats, { once: true });

  // --- The HUD

  function near(): 'smith' | 'statue' | null {
    if (!player || world.level.kind !== 'camp') return null;
    const close = (rect: Rect | null) => rect && distance(player!.body, centerOf(rect)) < NEAR + (rect.w * TILE) / 2;
    if (close(world.level.smith)) return 'smith';
    if (close(world.level.statue)) return 'statue';
    return null;
  }

  controls.onAct = () => {
    const what = near();
    if (what === 'smith') panel = panel === 'smith' ? null : 'smith';
    else if (what === 'statue') panel = panel === 'heroes' ? null : 'heroes';
    else return;
    drawHud();
  };

  controls.onInput = () => {
    if (hinted) return;
    hinted = true;
    drawHud();
  };

  const handlers: HudHandlers = {
    logIn: () => void window.potok.openLogin(),
    retry: () => {
      status = 'joining';
      drawHud();
      void (room.meId === null ? room.join() : room.rejoin()).then(joined);
    },
    playHere: () => {
      const last = room.claim();
      if (player && last) player.body = { x: last.x, y: last.y, vx: 0, vy: 0 };
      drawHud();
    },
    pick: choose,
    open: (next) => {
      panel = next;
      drawHud();
    },
    buyPotion: () => {
      if (!player) return;
      const price = potionPrice(player.hero.lvl);
      if (player.hero.gold < price || player.hero.pot >= MAX_POTIONS) return;
      setHero({ ...player.hero, gold: player.hero.gold - price, pot: player.hero.pot + 1 }, true);
      drawHud();
    },
    upgrade: (slot: Slot) => {
      if (!player) return;
      const item = player.hero.eq[slot];
      const price = upgradePrice(item);
      if (player.hero.gold < price || (item?.l ?? 0) >= upgradeCap(player.hero.lvl)) return;
      const better = item ? { ...item, l: item.l + 1 } : { q: 0, l: 1 };
      setHero({ ...player.hero, gold: player.hero.gold - price, eq: { ...player.hero.eq, [slot]: better } }, true);
      drawHud();
    },
    setStart: (floor) => room.setStart(floor),
    toggleFullscreen: () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      // The phone apps refuse it or close it at once: the game goes on as it was.
      else void Promise.resolve(gameEl.requestFullscreen()).catch(() => {});
    },
    press: (button, down) => controls.press(button, down),
  };

  document.addEventListener('fullscreenchange', () => {
    drawHud();
    fit();
  }, listen);
  window.addEventListener('focus', () => drawHud(), listen);
  window.addEventListener('blur', () => drawHud(), listen);

  function members(): Member[] {
    const list: Member[] = [];
    const own = ownMember();
    if (own) list.push(own);
    for (const other of others) {
      if (other.mine) continue;
      list.push({ id: other.profile.profile_id, x: other.body.x, y: other.body.y, alive: other.state.s === 0, run: other.state.r, floor: other.state.f, cp: other.state.cp });
    }
    return list;
  }

  function hudState(): HudState {
    const game = room.game;
    const level = world.level;
    const list = members();
    const there = list.filter((m) => (game.phase === 'floor' ? m.run === game.run && m.floor === game.floor : m.floor === 0));
    const exitOpen = !level.boss || game.bossDown || !world.bossAlive();
    let standing: HudState['standing'] = null;
    if (game.phase === 'camp' && there.length > 0) standing = { on: there.filter((m) => onRect(level.exit, m)).length, of: there.length, which: 'portal' };
    else if (game.phase === 'floor') {
      const alive = there.filter((m) => m.alive);
      const onStairs = exitOpen ? alive.filter((m) => onRect(level.exit, m)).length : 0;
      const onUp = alive.filter((m) => onRect(level.up, m)).length;
      if (onStairs > 0) standing = { on: onStairs, of: alive.length, which: 'stairs' };
      else if (onUp > 0) standing = { on: onUp, of: alive.length, which: 'up' };
    }
    const guardian = [...world.monsters.values()].find((m) => m.kind === 'guardian' && m.awake);
    const deepestStart = commonStart(list.length > 0 ? list : []);
    const starts: number[] = [];
    for (let floor = 1; floor <= deepestStart; floor += BOSS_EVERY) starts.push(floor);

    const reviving = player?.reviving;
    const revivingName = reviving ? room.profiles.find((p) => p.profile_id === reviving.id)?.username ?? '?' : null;

    const party: Mate[] = room.profiles.map((profile) => {
      const me = profile.profile_id === room.meId;
      if (me && player && room.active) return { profile, cls: player.cls, level: player.hero.lvl, hp: player.hp, mh: player.stats.maxHp, down: player.down, me };
      const other = others.find((o) => o.profile.profile_id === profile.profile_id);
      if (other) return { profile, cls: other.state.c, level: other.state.l, hp: other.state.hp, mh: other.state.mh, down: other.state.s === 1, me };
      return { profile, cls: null, level: null, hp: 0, mh: 1, down: false, me };
    });

    const now = performance.now();
    toasts = toasts.filter((item) => now - item.at < TOAST_MS);

    return {
      status,
      lang,
      meId: room.meId,
      hostId: room.host(),
      isHost: room.isHost(),
      active: room.active,
      game,
      party,
      save,
      cls: player?.cls ?? null,
      hero: player?.hero ?? null,
      stats: player?.stats ?? null,
      hp: player?.hp ?? 0,
      down: player?.down ?? false,
      alone: room.profiles.length <= 1,
      skillWait: player?.skillWait() ?? 0,
      reviving: reviving && revivingName ? { name: revivingName, share: reviving.ms / REVIVE_MS } : null,
      panel,
      toasts,
      feats,
      near: near(),
      standing,
      boss: guardian ? { hp: guardian.hp, max: guardian.max } : null,
      exitOpen,
      starts,
      start: startFloor(game, list.length > 0 ? list : []),
      touch: controls.touch,
      focused: document.hasFocus(),
      hinted,
      fullscreen: document.fullscreenElement === gameEl,
      canFullscreen: document.fullscreenEnabled,
    };
  }

  let hudAt = 0;
  function drawHud() {
    hudAt = performance.now();
    const state = hudState();
    render(topBar(state, t, handlers), barRoot);
    render(overlay(state, t, handlers), layerRoot);
  }

  function drawStick() {
    const held = controls.stick;
    stick.classList.toggle('hidden', !held);
    if (!held) return;
    const dx = held.to.x - held.from.x;
    const dy = held.to.y - held.from.y;
    const reach = Math.min(1, 44 / (Math.hypot(dx, dy) || 1));
    stick.style.transform = `translate(${held.from.x}px, ${held.from.y}px)`;
    knob.style.transform = `translate(${dx * reach}px, ${dy * reach}px)`;
  }

  // --- Each step

  function ownMember(): Member | null {
    if (!player || status !== 'joined' || !room.active || room.meId === null) return null;
    const game = room.game;
    return {
      id: room.meId,
      x: player.body.x,
      y: player.body.y,
      alive: !player.down,
      run: game.phase === 'floor' ? game.run : '',
      floor: game.phase === 'floor' ? game.floor : 0,
      cp: player.hero.cp,
    };
  }

  /** On a phone, blows go to the nearest monster in front, or the nearest close by. */
  function autoAim(): number | null {
    if (!player || world.level.kind !== 'floor') return null;
    const reach = CLASSES[player.cls].attack === 'swing' ? CLASSES.warrior.reach + 40 : CLASSES[player.cls].reach * 0.8;
    let best: { angle: number; score: number } | null = null;
    for (const target of world.targets()) {
      const d = distance(target, player.body) - KINDS[target.kind].radius;
      if (d > reach) continue;
      const angle = Math.atan2(target.y - player.body.y, target.x - player.body.x);
      const turn = Math.abs(Math.atan2(Math.sin(angle - player.facing), Math.cos(angle - player.facing)));
      const score = d + turn * 60;
      if (!best || score < best.score) best = { angle, score };
    }
    return best?.angle ?? null;
  }

  function aim(): number | null {
    if (!player) return null;
    if (controls.touch) return autoAim();
    const pointer = controls.pointer();
    if (!pointer) return null;
    const at = renderer.toWorld(pointer.x, pointer.y);
    return Math.atan2(at.y - player.body.y, at.x - player.body.x);
  }

  function step(now: number) {
    const game = room.game;
    const playing = !!player && status === 'joined' && room.active;
    others = room.others(now, STEP_MS / 1000);

    if (player) {
      const mates: PlayerMate[] = others
        .filter((o) => !o.mine && o.state.r === (game.phase === 'floor' ? game.run : '') && o.state.f === (game.phase === 'floor' ? game.floor : 0))
        .map((o) => ({ id: o.profile.profile_id, x: o.body.x, y: o.body.y, down: o.state.s === 1 }));
      let input: Input = NO_INPUT;
      if (playing) input = options.bot?.({ world, player, others, game, meId: room.meId }) ?? controls.read(aim());
      // What was asked while not playing (a card open, another window) is dropped.
      else controls.read(null);
      const wasDown = player.down;
      player.step(STEP_MS, input, world, mates);
      if (player.down !== wasDown) drawHud();
      for (const drop of world.collect(player.body, STEP_MS)) take(drop);
    }

    world.step(STEP_MS);
    room.step(now, STEP_MS, ownMember(), world.level, world.bossAlive());

    if (room.deciding(now) && game.phase === 'floor') {
      const prey = members()
        .filter((m) => m.run === game.run && m.floor === game.floor)
        .map((m) => {
          const other = others.find((o) => o.profile.profile_id === m.id);
          const taunt = m.id === room.meId ? !!player && player.cls === 'warrior' && player.shield > 0 : other?.state.c === 'warrior' && other.state.sk === 1;
          return { id: m.id, x: m.x, y: m.y, alive: m.alive, taunt };
        });
      world.hostStep(STEP_MS, prey);
    } else {
      world.glide(STEP_MS);
    }

    world.see(...others.filter((o) => !o.mine).map((o) => o.body));
  }

  // --- The loop

  let last = performance.now();
  let owed = 0;

  function frame(now: number) {
    if (signal.aborted) return;
    const dt = Math.min(100, now - last);
    last = now;
    owed += dt;
    while (owed >= STEP_MS) {
      owed -= STEP_MS;
      step(now);
    }

    if (player) {
      const went = room.send(now, status === 'joined' ? player.state(room.game) : null, player.events);
      if (went) player.events = [];
      else if (player.events.length > 24) player.events.splice(0, player.events.length - 24);
    } else {
      room.send(now, null, []);
    }

    const heroes: HeroView[] = [];
    if (player && status === 'joined' && room.active && room.meId !== null) {
      heroes.push({
        id: room.meId,
        name: room.profiles.find((p) => p.profile_id === room.meId)?.username ?? '',
        cls: player.cls,
        x: player.body.x,
        y: player.body.y,
        facing: player.facing,
        hue: hueOf(room.meId),
        moving: Math.hypot(player.body.vx, player.body.vy) > 8,
        down: player.down,
        shield: player.shield > 0,
        swing: player.swing,
        hurtAgo: player.hurtAgo,
        hp: player.hp,
        mh: player.stats.maxHp,
        level: player.hero.lvl,
        me: true,
        revive: 0,
      });
    }
    for (const other of others) {
      const s = other.state;
      const game = room.game;
      if (s.r !== (game.phase === 'floor' ? game.run : '') || s.f !== (game.phase === 'floor' ? game.floor : 0)) continue;
      heroes.push({
        id: other.profile.profile_id,
        name: other.profile.username,
        cls: s.c,
        x: other.body.x,
        y: other.body.y,
        facing: s.o / 100,
        hue: hueOf(other.profile.profile_id),
        moving: Math.hypot(other.body.vx, other.body.vy) > 8,
        down: s.s === 1,
        shield: s.sk === 1,
        swing: 0,
        hurtAgo: Infinity,
        hp: s.hp,
        mh: s.mh,
        level: s.l,
        me: other.mine,
        revive: player?.reviving?.id === other.profile.profile_id ? player.reviving.ms / REVIVE_MS : 0,
      });
    }

    const pointer = controls.pointer();
    const level = world.level;
    renderer.draw({
      world,
      heroes,
      camera: player && room.active ? player.body : others.find((o) => o.mine)?.body ?? level.start,
      now,
      aim: pointer && player && level.kind === 'floor' ? renderer.toWorld(pointer.x, pointer.y) : null,
      exitOpen: !level.boss || room.game.bossDown || !world.bossAlive(),
      hurtAgo: player?.hurtAgo ?? Infinity,
    });
    drawStick();
    if (now - hudAt >= HUD_EVERY_MS) {
      drawHud();
      void flushSave(false);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  drawHud();

  options.expose?.(
    () => ({
      status,
      meId: room.meId,
      active: room.active,
      host: room.host(),
      deciding: room.deciding(),
      game: room.game,
      place: { kind: world.level.kind, floor: world.level.floor },
      cls: player?.cls ?? null,
      hero: player?.hero ?? null,
      hp: player?.hp ?? 0,
      down: player?.down ?? false,
      at: player ? { x: Math.round(player.body.x), y: Math.round(player.body.y) } : null,
      monsters: world.monsters.size,
      awake: [...world.monsters.values()].filter((m) => m.awake).length,
      dead: world.dead.size,
      mons: [...world.monsters.values()].filter((m) => m.awake).map((m) => [m.id, Math.round(m.x), Math.round(m.y)]),
      others: others.map((o) => ({ id: o.profile.profile_id, x: Math.round(o.body.x), y: Math.round(o.body.y), f: o.state.f, s: o.state.s, hp: o.state.hp })),
      sent: { ...room.sent },
      feats: feats.length,
      panel,
    }),
    {
      pick: choose,
      open: (next) => {
        panel = next;
        drawHud();
      },
      hurt: (damage) => world.onHurt(damage),
    },
  );
}
