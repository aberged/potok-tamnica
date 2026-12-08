// The screen: the place drawn once into a picture of its own, the figures on
// it, what this page has not seen yet in black, the dark around the party's
// lights, and a small map in the corner.

import {
  ANVIL,
  BRAZIER,
  PORTAL,
  STAIRS,
  STATUE,
  TILE,
  UP,
  centerOf,
  isSolid,
  tileAt,
  type Level,
} from './dungeon';
import { clamp, type Point } from './geometry';
import { hash, mulberry32 } from './rng';
import { KINDS } from './monsters';
import type { World } from './world';
import {
  drawBar,
  drawBlast,
  drawFx,
  drawHero,
  drawMonster,
  drawNumbers,
  drawPickup,
  drawShot,
  type HeroLook,
} from './paint';

export type HeroView = HeroLook & {
  id: number;
  name: string;
  hp: number;
  mh: number;
  level: number;
  me: boolean;
  /** Being picked up by this page's player: 0 to 1. */
  revive: number;
};

export type View = {
  world: World;
  heroes: readonly HeroView[];
  /** The middle of the screen, in world units. */
  camera: Point;
  now: number;
  /** The mouse, in world units, for the aim. */
  aim: Point | null;
  /** The stairs of this floor are open. */
  exitOpen: boolean;
  /** Ms since this page's player took a blow, for the shake. */
  hurtAgo: number;
};

/** Device pixels per CSS pixel, no more: a phone at 3 draws a lot for little. */
const MAX_DPR = 2;
/** The screen shows about this many tiles along its shorter side. */
const TILES_ACROSS = 11;
/** The dark is drawn at a quarter of the size and stretched: light is soft anyway. */
const DARK_SCALE = 0.25;
const MINIMAP_TILE = 2;

type Palette = { ground: string; groundAlt: string; grout: string; wallTop: string; wallFace: string; wallDark: string; void: string };

const DUNGEON: Palette = {
  ground: '#2b2634',
  groundAlt: '#312b3b',
  grout: '#1d1924',
  wallTop: '#5a5268',
  wallFace: '#433c50',
  wallDark: '#2a2433',
  void: '#0b0910',
};

const CAMP: Palette = {
  ground: '#3a3229',
  groundAlt: '#41382d',
  grout: '#2a241d',
  wallTop: '#6b5d4c',
  wallFace: '#51463a',
  wallDark: '#2f2820',
  void: '#0e0b09',
};

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  /** CSS px per world unit. */
  private zoom = 1;
  private camera: Point = { x: 0, y: 0 };
  private baked: { level: Level; canvas: HTMLCanvasElement } | null = null;
  private fog: { level: Level; version: number; canvas: HTMLCanvasElement } | null = null;
  private minimap: { level: Level; version: number; canvas: HTMLCanvasElement } | null = null;
  private dark = document.createElement('canvas');

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  fit(width: number, height: number) {
    const w = Math.max(120, Math.floor(width));
    const h = Math.max(120, Math.floor(height));
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    if (w === this.cssW && h === this.cssH && dpr === this.dpr) return;
    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.zoom = clamp(Math.min(w, h) / (TILES_ACROSS * TILE), 0.85, 2.6);
    this.dark.width = Math.max(1, Math.round(w * DARK_SCALE));
    this.dark.height = Math.max(1, Math.round(h * DARK_SCALE));
  }

  /** A point on the screen (client px) in world units. */
  toWorld(clientX: number, clientY: number): Point {
    const box = this.canvas.getBoundingClientRect();
    return {
      x: this.camera.x + (clientX - box.left - this.cssW / 2) / this.zoom,
      y: this.camera.y + (clientY - box.top - this.cssH / 2) / this.zoom,
    };
  }

  draw(view: View) {
    const { world, now } = view;
    const level = world.level;
    const ctx = this.ctx;
    const palette = level.kind === 'camp' ? CAMP : DUNGEON;
    const shake = view.hurtAgo < 150 ? (1 - view.hurtAgo / 150) * 3 : 0;
    this.camera = {
      x: view.camera.x + (shake ? (Math.random() - 0.5) * shake : 0),
      y: view.camera.y + (shake ? (Math.random() - 0.5) * shake : 0),
    };
    const s = this.zoom * this.dpr;
    const ox = this.canvas.width / 2 - this.camera.x * s;
    const oy = this.canvas.height / 2 - this.camera.y * s;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = palette.void;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(s, 0, 0, s, ox, oy);
    ctx.imageSmoothingEnabled = true;

    // The place, and what moves on it.
    ctx.drawImage(this.bake(level), 0, 0, level.w * TILE, level.h * TILE);
    this.drawWays(level, view, now);

    for (const pickup of world.pickups) drawPickup(ctx, pickup, now);
    for (const blast of world.blasts) drawBlast(ctx, blast);

    type Figure = { y: number; draw: () => void };
    const figures: Figure[] = [];
    for (const m of world.monsters.values()) {
      const at = world.shown.get(m.id) ?? m;
      const right = at.vx >= -1;
      figures.push({
        y: at.y,
        draw: () => drawMonster(ctx, m.kind, at.x, at.y, now, right, world.flash.has(m.id), world.winding.has(m.id), m.id),
      });
    }
    for (const hero of view.heroes) figures.push({ y: hero.y, draw: () => drawHero(ctx, hero, now) });
    figures.sort((a, b) => a.y - b.y);
    for (const figure of figures) figure.draw();

    for (const shot of world.shots) drawShot(ctx, shot, now);
    for (const fx of world.fx) drawFx(ctx, fx);

    // What this page has not seen, then the dark.
    if (level.kind === 'floor') ctx.drawImage(this.fogOf(world), 0, 0, level.w * TILE, level.h * TILE);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.drawDark(view, level);

    // Over the dark: life bars, names, numbers.
    ctx.setTransform(s, 0, 0, s, ox, oy);
    const font = 11 / this.zoom;
    for (const m of world.monsters.values()) {
      if (m.hp >= m.max || m.kind === 'guardian') continue;
      const at = world.shown.get(m.id) ?? m;
      drawBar(ctx, at.x, at.y - KINDS[m.kind].radius - 9, KINDS[m.kind].radius * 2, m.hp / m.max, '#ff5d5d');
    }
    for (const hero of view.heroes) {
      drawBar(ctx, hero.x, hero.y - 27, 24, hero.hp / Math.max(1, hero.mh), hero.down ? '#888' : hero.me ? '#5ee07a' : '#63c3ff');
      ctx.font = `${hero.me ? 700 : 500} ${font}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = font / 4;
      ctx.strokeStyle = 'rgba(8, 6, 12, 0.8)';
      const label = `${hero.name} · ${hero.level}`;
      ctx.strokeText(label, hero.x, hero.y - 29, 160);
      ctx.fillStyle = hero.me ? '#ffffff' : '#e3e7ef';
      ctx.fillText(label, hero.x, hero.y - 29, 160);
      if (hero.revive > 0) {
        ctx.beginPath();
        ctx.arc(hero.x, hero.y, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hero.revive);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#7dffa0';
        ctx.stroke();
      }
    }
    for (const fx of world.fx) drawNumbers(ctx, fx, 13 / this.zoom);

    if (view.aim) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 1.4 / this.zoom;
      ctx.beginPath();
      ctx.arc(view.aim.x, view.aim.y, 6 / this.zoom, 0, Math.PI * 2);
      ctx.moveTo(view.aim.x - 10 / this.zoom, view.aim.y);
      ctx.lineTo(view.aim.x - 3 / this.zoom, view.aim.y);
      ctx.moveTo(view.aim.x + 3 / this.zoom, view.aim.y);
      ctx.lineTo(view.aim.x + 10 / this.zoom, view.aim.y);
      ctx.stroke();
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (level.kind === 'floor') this.drawMinimap(view, level);
  }

  /** The portal, the stairs and the way up, which glow and turn. */
  private drawWays(level: Level, view: View, now: number) {
    const ctx = this.ctx;
    const glowAt = (rect: Level['exit'], color: [number, number, number], open: boolean) => {
      if (!rect) return;
      const c = centerOf(rect);
      const pulse = 0.5 + 0.5 * Math.sin(now / 300);
      const r = rect.w * TILE * 0.5;
      const gradient = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, r * 1.3);
      gradient.addColorStop(0, `rgba(${color.join(',')}, ${open ? 0.55 + 0.25 * pulse : 0.12})`);
      gradient.addColorStop(1, `rgba(${color.join(',')}, 0)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(c.x - r * 1.4, c.y - r * 1.4, r * 2.8, r * 2.8);
      if (!open) return;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(now / 1400);
      ctx.strokeStyle = `rgba(${color.join(',')}, ${0.65 + 0.3 * pulse})`;
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(r * 0.35, 0, r * 0.38, -1.2, 1.2);
        ctx.stroke();
      }
      ctx.restore();
    };

    if (level.kind === 'camp') glowAt(level.exit, [176, 120, 255], true);
    else {
      glowAt(level.up, [110, 170, 255], true);
      glowAt(level.exit, [255, 200, 110], view.exitOpen);
      if (!view.exitOpen && level.exit) {
        // Shut: bars over the stairs until the guardian falls.
        const x0 = level.exit.x * TILE;
        const y0 = level.exit.y * TILE;
        ctx.strokeStyle = '#7a7f8a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 1; i < 6; i++) {
          ctx.moveTo(x0 + (i * level.exit.w * TILE) / 6, y0 + 2);
          ctx.lineTo(x0 + (i * level.exit.w * TILE) / 6, y0 + level.exit.h * TILE - 2);
        }
        ctx.stroke();
      }
    }

    // Fire in the camp's braziers.
    if (level.kind === 'camp') {
      for (let ty = 0; ty < level.h; ty++) {
        for (let tx = 0; tx < level.w; tx++) {
          if (tileAt(level, tx, ty) !== BRAZIER) continue;
          const x = (tx + 0.5) * TILE;
          const y = (ty + 0.5) * TILE - 6;
          for (let i = 0; i < 3; i++) {
            const flick = Math.sin(now / (70 + i * 23) + tx + i) * 2;
            ctx.beginPath();
            ctx.ellipse(x + (i - 1) * 4, y - 4 + flick, 4 - i * 0.6, 8 - i, 0, 0, Math.PI * 2);
            ctx.fillStyle = ['rgba(255,120,40,0.85)', 'rgba(255,180,60,0.85)', 'rgba(255,240,170,0.9)'][i];
            ctx.fill();
          }
        }
      }
    }
  }

  private drawDark(view: View, level: Level) {
    const dark = this.dark;
    const d = dark.getContext('2d')!;
    const k = DARK_SCALE * this.zoom;
    const toDark = (p: Point) => ({
      x: dark.width / 2 + (p.x - this.camera.x) * k,
      y: dark.height / 2 + (p.y - this.camera.y) * k,
    });
    d.globalCompositeOperation = 'source-over';
    d.clearRect(0, 0, dark.width, dark.height);
    d.fillStyle = level.kind === 'camp' ? 'rgba(8, 6, 14, 0.35)' : 'rgba(6, 4, 12, 0.78)';
    d.fillRect(0, 0, dark.width, dark.height);
    d.globalCompositeOperation = 'destination-out';
    const light = (p: Point, radius: number, strength: number) => {
      const c = toDark(p);
      const r = radius * k;
      const g = d.createRadialGradient(c.x, c.y, r * 0.15, c.x, c.y, r);
      g.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      d.fillStyle = g;
      d.fillRect(c.x - r, c.y - r, r * 2, r * 2);
    };
    for (const hero of view.heroes) light(hero, hero.me ? TILE * 6.5 : TILE * 4.5, hero.me ? 1 : 0.85);
    for (const shot of view.world.shots) if (shot.kind === 'fire') light(shot, TILE * 1.6, 0.6);
    for (const fx of view.world.fx) if (fx.kind === 'burst') light(fx, (fx.r ?? 30) * 2, 0.6 * (1 - fx.t / fx.life));
    if (level.up) light(centerOf(level.up), TILE * 2.5, 0.6);
    if (level.exit && (level.kind === 'camp' || view.exitOpen)) light(centerOf(level.exit), TILE * 2.5, 0.7);
    if (level.kind === 'camp') {
      for (let ty = 0; ty < level.h; ty++) {
        for (let tx = 0; tx < level.w; tx++) {
          if (tileAt(level, tx, ty) === BRAZIER) light({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE }, TILE * 5, 0.9);
        }
      }
    }
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.drawImage(dark, 0, 0, this.canvas.width, this.canvas.height);
  }

  private fogOf(world: World): HTMLCanvasElement {
    const level = world.level;
    if (this.fog && this.fog.level === level && this.fog.version === world.exploredVersion) return this.fog.canvas;
    const canvas = this.fog?.level === level ? this.fog.canvas : document.createElement('canvas');
    canvas.width = level.w;
    canvas.height = level.h;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(level.w, level.h);
    for (let i = 0; i < level.w * level.h; i++) {
      image.data[i * 4 + 3] = world.explored[i] ? 0 : 255;
    }
    ctx.putImageData(image, 0, 0);
    // Stretched with smoothing, the edge of the seen goes soft.
    const soft = document.createElement('canvas');
    soft.width = level.w * 4;
    soft.height = level.h * 4;
    const sctx = soft.getContext('2d')!;
    sctx.imageSmoothingEnabled = true;
    sctx.fillStyle = DUNGEON.void;
    sctx.drawImage(canvas, 0, 0, soft.width, soft.height);
    sctx.globalCompositeOperation = 'source-in';
    sctx.fillRect(0, 0, soft.width, soft.height);
    this.fog = { level, version: world.exploredVersion, canvas: soft };
    return soft;
  }

  private drawMinimap(view: View, level: Level) {
    const world = view.world;
    if (!this.minimap || this.minimap.level !== level || this.minimap.version !== world.exploredVersion) {
      const canvas = this.minimap?.level === level ? this.minimap.canvas : document.createElement('canvas');
      canvas.width = level.w * MINIMAP_TILE;
      canvas.height = level.h * MINIMAP_TILE;
      const m = canvas.getContext('2d')!;
      m.clearRect(0, 0, canvas.width, canvas.height);
      for (let ty = 0; ty < level.h; ty++) {
        for (let tx = 0; tx < level.w; tx++) {
          if (!world.explored[ty * level.w + tx]) continue;
          const tile = tileAt(level, tx, ty);
          if (isSolid(tile)) continue;
          m.fillStyle = tile === STAIRS ? '#ffc86e' : tile === UP ? '#6eaaff' : 'rgba(210, 205, 225, 0.55)';
          m.fillRect(tx * MINIMAP_TILE, ty * MINIMAP_TILE, MINIMAP_TILE, MINIMAP_TILE);
        }
      }
      this.minimap = { level, version: world.exploredVersion, canvas };
    }
    const ctx = this.ctx;
    const scale = this.dpr * Math.min(1.6, Math.max(1, this.cssW / 500));
    const w = this.minimap.canvas.width * scale;
    const h = this.minimap.canvas.height * scale;
    const x0 = this.canvas.width - w - 10 * this.dpr;
    const y0 = 10 * this.dpr;
    ctx.fillStyle = 'rgba(8, 6, 14, 0.55)';
    ctx.fillRect(x0 - 4 * this.dpr, y0 - 4 * this.dpr, w + 8 * this.dpr, h + 8 * this.dpr);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.minimap.canvas, x0, y0, w, h);
    ctx.imageSmoothingEnabled = true;
    const k = (MINIMAP_TILE * scale) / TILE;
    for (const hero of view.heroes) {
      ctx.fillStyle = hero.me ? '#ffffff' : '#63c3ff';
      ctx.beginPath();
      ctx.arc(x0 + hero.x * k, y0 + hero.y * k, (hero.me ? 2.6 : 2) * this.dpr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** The place as a picture, made once per level. One pixel per world unit. */
  private bake(level: Level): HTMLCanvasElement {
    if (this.baked?.level === level) return this.baked.canvas;
    const canvas = this.baked?.canvas ?? document.createElement('canvas');
    canvas.width = level.w * TILE;
    canvas.height = level.h * TILE;
    const ctx = canvas.getContext('2d')!;
    const palette = level.kind === 'camp' ? CAMP : DUNGEON;
    const random = mulberry32(hash('look', level.floor, level.w, level.tiles.length, level.spawns.length));
    ctx.fillStyle = palette.void;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const open = (tx: number, ty: number) => !isSolid(tileAt(level, tx, ty));

    for (let ty = 0; ty < level.h; ty++) {
      for (let tx = 0; tx < level.w; tx++) {
        const tile = tileAt(level, tx, ty);
        const x = tx * TILE;
        const y = ty * TILE;
        if (!isSolid(tile) || tile === ANVIL || tile === STATUE || tile === BRAZIER) {
          // Ground: flagstones, each a shade apart, with grout between.
          ctx.fillStyle = palette.grout;
          ctx.fillRect(x, y, TILE, TILE);
          const half = TILE / 2;
          for (let qy = 0; qy < 2; qy++) {
            for (let qx = 0; qx < 2; qx++) {
              ctx.fillStyle = random() < 0.5 ? palette.ground : palette.groundAlt;
              ctx.fillRect(x + qx * half + 1, y + qy * half + 1, half - 2, half - 2);
            }
          }
          if (random() < 0.12) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
            ctx.fillRect(x + random() * 26 + 2, y + random() * 26 + 2, 3, 2);
          }
          if (level.kind === 'camp' && random() < 0.25) {
            ctx.fillStyle = 'rgba(110, 140, 70, 0.35)';
            ctx.fillRect(x + random() * 28, y + random() * 28, 2, 3);
          }
          // A shadow under the wall above.
          if (!open(tx, ty - 1)) {
            const g = ctx.createLinearGradient(0, y, 0, y + 12);
            g.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(x, y, TILE, 12);
          }
        }

        switch (tile) {
          case STAIRS:
            for (let i = 0; i < 4; i++) {
              const inset = i * 3.5;
              ctx.fillStyle = `rgb(${70 - i * 14}, ${60 - i * 12}, ${78 - i * 14})`;
              ctx.fillRect(x + inset, y + inset, TILE - inset * 2, TILE - inset * 2);
            }
            break;
          case UP:
          case PORTAL: {
            ctx.fillStyle = tile === PORTAL ? '#2c2140' : '#1f2a40';
            ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
            break;
          }
          case ANVIL:
            if (tileAt(level, tx - 1, ty) !== ANVIL && tileAt(level, tx, ty - 1) !== ANVIL) this.anvil(ctx, x, y);
            break;
          case STATUE:
            if (tileAt(level, tx - 1, ty) !== STATUE && tileAt(level, tx, ty - 1) !== STATUE) this.statue(ctx, x, y);
            break;
          case BRAZIER:
            ctx.fillStyle = '#3b3640';
            ctx.beginPath();
            ctx.ellipse(x + 16, y + 18, 11, 8, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#1a171d';
            ctx.beginPath();
            ctx.ellipse(x + 16, y + 15, 8, 4, 0, 0, Math.PI * 2);
            ctx.fill();
            break;
          default:
            break;
        }

        if (tile === 0 && (open(tx, ty + 1) || open(tx, ty - 1) || open(tx - 1, ty) || open(tx + 1, ty))) {
          // A wall seen from the floor: a face toward the room below, a cap on top.
          ctx.fillStyle = palette.wallDark;
          ctx.fillRect(x, y, TILE, TILE);
          if (open(tx, ty + 1)) {
            ctx.fillStyle = palette.wallFace;
            ctx.fillRect(x, y + 10, TILE, TILE - 10);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
            const shift = (tx + ty) % 2 === 0 ? 0 : 8;
            for (let row = 0; row < 2; row++) {
              ctx.fillRect(x, y + 10 + row * 11, TILE, 1);
              for (let bx = (shift + row * 8) % 16; bx < TILE; bx += 16) ctx.fillRect(x + bx, y + 10 + row * 11, 1, 11);
            }
          }
          ctx.fillStyle = palette.wallTop;
          ctx.fillRect(x, y, TILE, open(tx, ty + 1) ? 10 : TILE);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
          ctx.fillRect(x, y, TILE, 2);
          if (!open(tx, ty + 1)) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
            ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);
          }
        }
      }
    }

    this.baked = { level, canvas };
    return canvas;
  }

  private anvil(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = '#4b4138';
    ctx.fillRect(x + 12, y + 30, 40, 26);
    ctx.fillStyle = '#2f3338';
    ctx.beginPath();
    ctx.moveTo(x + 6, y + 18);
    ctx.lineTo(x + 50, y + 18);
    ctx.lineTo(x + 58, y + 24);
    ctx.lineTo(x + 46, y + 30);
    ctx.lineTo(x + 18, y + 30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fillRect(x + 8, y + 18, 42, 2);
    ctx.fillStyle = '#6a4a2a';
    ctx.fillRect(x + 50, y + 34, 4, 18);
  }

  private statue(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = '#4c4757';
    ctx.fillRect(x + 6, y + 40, 52, 20);
    ctx.fillStyle = '#6e6880';
    ctx.beginPath();
    ctx.arc(x + 32, y + 12, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 22, y + 22);
    ctx.lineTo(x + 42, y + 22);
    ctx.lineTo(x + 46, y + 42);
    ctx.lineTo(x + 18, y + 42);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#8e88a0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + 44, y + 6);
    ctx.lineTo(x + 40, y + 34);
    ctx.stroke();
  }
}
