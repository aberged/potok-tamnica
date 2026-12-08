// How things look: heroes, monsters, loot, shots and effects, drawn with
// shapes in world units (the renderer sets the scale). Nothing here comes
// from an image: every figure is a few paths, so it is sharp at any size.

import { KINDS, type MonsterKind } from './monsters';
import type { ClassId, Item } from './hero';
import type { Shot } from './combat';
import type { Blast, Fx, Pickup } from './world';

type Ctx = CanvasRenderingContext2D;

export const QUALITY_COLORS = ['#cfd3da', '#62d26f', '#4aa8ff', '#b673ff', '#ffab45'];

/** A colour of one's own, the same on every page. */
export function hueOf(profileId: number): number {
  return (profileId * 137) % 360;
}

const OUTLINE = '#120f18';

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
}

function circle(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

export function shadow(ctx: Ctx, x: number, y: number, r: number) {
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ellipse(ctx, x, y, r * 1.05, r * 0.42);
  ctx.fill();
}

/** A rounded rectangle; older WebViews have no roundRect, and get square corners. */
function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function stroke(ctx: Ctx, width = 1.6) {
  ctx.lineWidth = width;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
}

// --- Heroes

export type HeroLook = {
  cls: ClassId;
  x: number;
  y: number;
  facing: number;
  hue: number;
  moving: boolean;
  down: boolean;
  shield: boolean;
  /** 1 just after a swing, down to 0. */
  swing: number;
  /** Ms since the last blow taken (this page's player only). */
  hurtAgo: number;
};

export function drawHero(ctx: Ctx, look: HeroLook, now: number) {
  const { x, y, hue } = look;
  const right = Math.cos(look.facing) >= 0;
  const bob = look.moving && !look.down ? Math.abs(Math.sin(now / 85)) * 2.2 : 0;
  const cloth = `hsl(${hue} 52% 46%)`;
  const clothDark = `hsl(${hue} 50% 32%)`;

  shadow(ctx, x, y + 9, 10);
  ctx.save();
  ctx.translate(x, y + 2);
  if (look.down) {
    ctx.rotate(right ? Math.PI / 2 : -Math.PI / 2);
    ctx.globalAlpha = 0.75;
  }
  ctx.translate(0, -bob);
  if (!right) ctx.scale(-1, 1);

  // Legs.
  const step = look.moving && !look.down ? Math.sin(now / 85) * 2.5 : 0;
  ctx.fillStyle = '#2b2433';
  ctx.fillRect(-4.5 + step * 0.5, 4, 3.4, 6);
  ctx.fillRect(1 - step * 0.5, 4, 3.4, 6);

  // Body: a robe for the healer, a tunic for the others.
  ctx.beginPath();
  if (look.cls === 'healer') {
    ctx.moveTo(-6, -4);
    ctx.lineTo(6, -4);
    ctx.lineTo(8.5, 9);
    ctx.lineTo(-8.5, 9);
  } else {
    rrect(ctx, -7, -5, 14, 12, 4);
  }
  ctx.closePath();
  ctx.fillStyle = cloth;
  ctx.fill();
  stroke(ctx);
  ctx.fillStyle = clothDark;
  ctx.fillRect(-6, 2.5, 12, 2.2);

  // Head.
  circle(ctx, 0, -10, 6.2);
  ctx.fillStyle = '#f0c49a';
  ctx.fill();
  stroke(ctx);

  switch (look.cls) {
    case 'warrior': {
      // Helmet with a slit, a round shield in front, the sword behind.
      ctx.beginPath();
      ctx.arc(0, -10.5, 6.6, Math.PI, 0);
      ctx.lineTo(6.6, -8);
      ctx.lineTo(-6.6, -8);
      ctx.closePath();
      ctx.fillStyle = '#a9b4bf';
      ctx.fill();
      stroke(ctx);
      ctx.fillStyle = OUTLINE;
      ctx.fillRect(1, -10.4, 5, 1.4);
      const swingTurn = look.swing > 0 ? -1.6 + (1 - look.swing) * 3 : -0.5;
      ctx.save();
      ctx.translate(4, 0);
      ctx.rotate(swingTurn);
      ctx.fillStyle = '#d9e2ea';
      ctx.fillRect(0, -1.3, 15, 2.6);
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 1.1;
      ctx.strokeRect(0, -1.3, 15, 2.6);
      ctx.fillStyle = '#7a5a2e';
      ctx.fillRect(-3, -2.5, 3, 5);
      ctx.restore();
      circle(ctx, -5, 1, 6);
      ctx.fillStyle = clothDark;
      ctx.fill();
      stroke(ctx);
      circle(ctx, -5, 1, 2.2);
      ctx.fillStyle = '#c9ced4';
      ctx.fill();
      break;
    }
    case 'archer': {
      // A pointed hood, and a bow toward where the archer aims.
      ctx.beginPath();
      ctx.moveTo(-7, -8);
      ctx.quadraticCurveTo(-6, -18, 1, -19);
      ctx.quadraticCurveTo(7, -16, 7, -8);
      ctx.quadraticCurveTo(3, -12, -2, -11);
      ctx.closePath();
      ctx.fillStyle = clothDark;
      ctx.fill();
      stroke(ctx);
      ctx.beginPath();
      ctx.arc(7, -2, 9, -1.2, 1.2);
      ctx.strokeStyle = '#8a5a2b';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(7 + Math.cos(-1.2) * 9, -2 + Math.sin(-1.2) * 9);
      ctx.lineTo(7 + Math.cos(1.2) * 9, -2 + Math.sin(1.2) * 9);
      ctx.strokeStyle = '#e8e2d0';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      break;
    }
    case 'healer': {
      // A soft hat, and a staff with a light.
      ctx.beginPath();
      ctx.ellipse(0, -13.5, 7.5, 3.2, 0, Math.PI, 0);
      ctx.fillStyle = '#efe6d2';
      ctx.fill();
      stroke(ctx, 1.2);
      ctx.strokeStyle = '#7a5a2e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(8, 9);
      ctx.lineTo(9, -14);
      ctx.stroke();
      const glow = 0.6 + 0.4 * Math.sin(now / 200);
      circle(ctx, 9, -16, 3.4);
      ctx.fillStyle = `rgba(255, 196, 92, ${0.55 + 0.45 * glow})`;
      ctx.fill();
      break;
    }
  }

  // Eye, toward the front.
  if (look.cls !== 'warrior') {
    ctx.fillStyle = OUTLINE;
    ctx.fillRect(2.4, -10.6, 1.6, 1.8);
  }
  ctx.restore();

  if (look.hurtAgo < 160) {
    ctx.fillStyle = `rgba(255, 60, 60, ${0.45 * (1 - look.hurtAgo / 160)})`;
    circle(ctx, x, y - 3, 13);
    ctx.fill();
  }

  if (look.shield) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 150);
    circle(ctx, x, y - 2, 17);
    ctx.fillStyle = `rgba(120, 190, 255, ${0.12 + 0.06 * pulse})`;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = `rgba(150, 210, 255, ${0.6 + 0.3 * pulse})`;
    ctx.stroke();
  }
}

// --- Monsters

export function drawMonster(ctx: Ctx, kind: MonsterKind, x: number, y: number, now: number, right: boolean, flash: boolean, wind: boolean, seed: number) {
  const r = KINDS[kind].radius;
  const t = now + seed * 137;
  shadow(ctx, x, y + r * 0.7, r * 0.9);
  ctx.save();
  ctx.translate(x, y);
  if (!right) ctx.scale(-1, 1);

  switch (kind) {
    case 'crawler': {
      const squash = 1 + Math.sin(t / 180) * 0.08;
      ctx.beginPath();
      ctx.ellipse(0, 2, r * squash, r * 0.8 / squash, 0, Math.PI, 0);
      ctx.quadraticCurveTo(r * squash, r * 0.75, 0, r * 0.75);
      ctx.quadraticCurveTo(-r * squash, r * 0.75, -r * squash, 2);
      ctx.closePath();
      ctx.fillStyle = '#4f8a3a';
      ctx.fill();
      stroke(ctx);
      ctx.fillStyle = '#6fb04f';
      ellipse(ctx, -3, -3, 5, 2.6);
      ctx.fill();
      ctx.fillStyle = '#f4f1d0';
      circle(ctx, 3, -2, 2.6);
      ctx.fill();
      circle(ctx, 8, -1, 2.2);
      ctx.fill();
      ctx.fillStyle = OUTLINE;
      circle(ctx, 3.8, -2, 1.2);
      ctx.fill();
      circle(ctx, 8.6, -1, 1);
      ctx.fill();
      break;
    }
    case 'bat': {
      const flap = Math.sin(t / 55);
      ctx.fillStyle = '#3d2a52';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -1);
        ctx.lineTo(side * 15, -6 - flap * 6);
        ctx.lineTo(side * 11, 1 - flap * 2);
        ctx.lineTo(side * 6, 4);
        ctx.closePath();
        ctx.fill();
        stroke(ctx, 1.2);
      }
      circle(ctx, 0, 0, r * 0.75);
      ctx.fillStyle = '#5a3d78';
      ctx.fill();
      stroke(ctx, 1.2);
      ctx.fillStyle = '#ff5d5d';
      circle(ctx, 2.2, -1, 1.3);
      ctx.fill();
      circle(ctx, -1, -1, 1.1);
      ctx.fill();
      break;
    }
    case 'archer': {
      // A skeleton with a bow.
      ctx.strokeStyle = '#e8e3d3';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -3);
      ctx.lineTo(0, 7);
      ctx.moveTo(-4, 0);
      ctx.lineTo(4, 0);
      ctx.moveTo(-3.5, 3);
      ctx.lineTo(3.5, 3);
      ctx.moveTo(0, 7);
      ctx.lineTo(-3, 12);
      ctx.moveTo(0, 7);
      ctx.lineTo(3, 12);
      ctx.stroke();
      circle(ctx, 0, -8, 5.5);
      ctx.fillStyle = '#efe9d8';
      ctx.fill();
      stroke(ctx, 1.3);
      ctx.fillStyle = OUTLINE;
      circle(ctx, 2, -8.5, 1.5);
      ctx.fill();
      circle(ctx, -1.5, -8.5, 1.3);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(6, 0, 8, -1.25, 1.25);
      ctx.strokeStyle = '#6b4a2f';
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    case 'warlock': {
      const float = Math.sin(t / 300) * 1.5;
      ctx.translate(0, float);
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.quadraticCurveTo(7, -10, 8, 10);
      ctx.lineTo(-8, 10);
      ctx.quadraticCurveTo(-7, -10, 0, -16);
      ctx.closePath();
      ctx.fillStyle = '#4b2b6b';
      ctx.fill();
      stroke(ctx);
      ctx.fillStyle = '#21142e';
      ellipse(ctx, 1, -8, 4.5, 4);
      ctx.fill();
      ctx.fillStyle = '#8dff8a';
      circle(ctx, 2.6, -8.4, 1.2);
      ctx.fill();
      circle(ctx, -0.6, -8.4, 1.1);
      ctx.fill();
      const glow = 0.5 + 0.5 * Math.sin(t / 160);
      circle(ctx, 10, -2, 3.2);
      ctx.fillStyle = `rgba(150, 255, 140, ${0.5 + 0.5 * glow})`;
      ctx.fill();
      break;
    }
    case 'guardian': {
      // A walking heap of stone with a fire inside.
      const sway = Math.sin(t / 260) * 1.5;
      ctx.fillStyle = '#56606e';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        rrect(ctx, side * 22 - 6, -6 + sway * side, 12, 22, 5);
        ctx.fill();
        stroke(ctx, 2);
      }
      ctx.beginPath();
      rrect(ctx, -18, -20, 36, 38, 10);
      ctx.fillStyle = '#6d7888';
      ctx.fill();
      stroke(ctx, 2.2);
      ctx.strokeStyle = '#3f4652';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-10, -14);
      ctx.lineTo(-4, -6);
      ctx.lineTo(-8, 4);
      ctx.moveTo(9, 8);
      ctx.lineTo(13, 14);
      ctx.stroke();
      const core = 0.6 + 0.4 * Math.sin(t / 140);
      circle(ctx, 0, 2, 6);
      ctx.fillStyle = `rgba(255, 140, 50, ${0.6 + 0.4 * core})`;
      ctx.fill();
      ctx.fillStyle = '#ffd36b';
      ctx.fillRect(-9, -12, 6, 3);
      ctx.fillRect(3, -12, 6, 3);
      break;
    }
  }
  ctx.restore();

  if (flash) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    circle(ctx, x, y, r * 1.05);
    ctx.fill();
  }
  if (wind) {
    const pulse = 0.5 + 0.5 * Math.sin(now / 50);
    circle(ctx, x, y, r + 4);
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(255, 150, 60, ${0.5 + 0.5 * pulse})`;
    ctx.stroke();
  }
}

export function drawBar(ctx: Ctx, x: number, y: number, width: number, share: number, color: string) {
  const h = 3.4;
  ctx.fillStyle = 'rgba(10, 8, 14, 0.75)';
  ctx.fillRect(x - width / 2 - 1, y - 1, width + 2, h + 2);
  ctx.fillStyle = color;
  ctx.fillRect(x - width / 2, y, width * Math.max(0, Math.min(1, share)), h);
}

// --- Loot

export function drawPickup(ctx: Ctx, pickup: Pickup, now: number) {
  const bob = Math.sin((now + pickup.x * 7) / 220) * 1.6;
  const { x } = pickup;
  const y = pickup.y - bob;
  shadow(ctx, pickup.x, pickup.y + 5, 5);
  switch (pickup.drop.kind) {
    case 'gold':
      circle(ctx, x, y, 4.2);
      ctx.fillStyle = '#ffcf3f';
      ctx.fill();
      stroke(ctx, 1.1);
      ctx.fillStyle = '#fff3b0';
      ctx.fillRect(x - 1.6, y - 2.4, 1.4, 2.2);
      break;
    case 'potion':
      ctx.beginPath();
      ctx.arc(x, y + 1.5, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = '#e8425a';
      ctx.fill();
      stroke(ctx, 1.1);
      ctx.fillStyle = '#d8d2c6';
      ctx.fillRect(x - 1.6, y - 6, 3.2, 3.6);
      break;
    case 'item':
      drawItem(ctx, x, y, pickup.drop.item, now);
      break;
  }
}

export function drawItem(ctx: Ctx, x: number, y: number, item: Item, now: number) {
  const color = QUALITY_COLORS[item.q] ?? QUALITY_COLORS[0];
  const glow = 0.5 + 0.5 * Math.sin(now / 180);
  circle(ctx, x, y, 9);
  ctx.fillStyle = `${color}${Math.round((0.18 + 0.15 * glow) * 255).toString(16).padStart(2, '0')}`;
  ctx.fill();
  ctx.beginPath();
  rrect(ctx, x - 5, y - 4, 10, 9, 2);
  ctx.fillStyle = '#8a5a2b';
  ctx.fill();
  stroke(ctx, 1.1);
  ctx.fillStyle = color;
  ctx.fillRect(x - 5, y - 1, 10, 2);
}

// --- Shots, circles and effects

export function drawShot(ctx: Ctx, s: Shot, now: number) {
  const angle = Math.atan2(s.vy, s.vx);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(angle);
  switch (s.kind) {
    case 'arrow':
      ctx.strokeStyle = '#e9dcc0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-10, 0);
      ctx.lineTo(4, 0);
      ctx.stroke();
      ctx.fillStyle = '#cfd6dd';
      ctx.beginPath();
      ctx.moveTo(6, 0);
      ctx.lineTo(2, -2.4);
      ctx.lineTo(2, 2.4);
      ctx.closePath();
      ctx.fill();
      break;
    case 'fire': {
      const flicker = 0.8 + 0.2 * Math.sin(now / 40);
      ctx.fillStyle = 'rgba(255, 120, 40, 0.35)';
      ellipse(ctx, -5, 0, 9, 4.5);
      ctx.fill();
      circle(ctx, 0, 0, 4.5 * flicker);
      ctx.fillStyle = '#ffb347';
      ctx.fill();
      circle(ctx, 0.8, 0, 2.2);
      ctx.fillStyle = '#fff1b8';
      ctx.fill();
      break;
    }
    case 'bone':
      ctx.rotate(now / 60);
      ctx.fillStyle = '#efe8d4';
      ctx.fillRect(-5, -1.2, 10, 2.4);
      circle(ctx, -5, 0, 2);
      ctx.fill();
      circle(ctx, 5, 0, 2);
      ctx.fill();
      break;
  }
  ctx.restore();
}

export function drawBlast(ctx: Ctx, b: Blast) {
  const near = 1 - b.left / b.total;
  circle(ctx, b.x, b.y, b.r);
  ctx.fillStyle = `rgba(220, 40, 60, ${0.1 + 0.25 * near})`;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = `rgba(255, 90, 90, ${0.5 + 0.4 * near})`;
  ctx.stroke();
  circle(ctx, b.x, b.y, b.r * near);
  ctx.fillStyle = 'rgba(255, 120, 90, 0.18)';
  ctx.fill();
}

const NUMBER_COLORS: Partial<Record<Fx['kind'], string>> = {
  dmg: '#fff1a8',
  hurt: '#ff6b6b',
  heal: '#7dffa0',
  gold: '#ffd34d',
  xp: '#9fd0ff',
};

/** Effects in the world, before the dark. Numbers are drawn after it, by `drawNumbers`. */
export function drawFx(ctx: Ctx, fx: Fx) {
  const share = fx.t / fx.life;
  switch (fx.kind) {
    case 'swing': {
      ctx.beginPath();
      ctx.moveTo(fx.x, fx.y);
      ctx.arc(fx.x, fx.y, fx.r ?? 48, (fx.angle ?? 0) - 0.95, (fx.angle ?? 0) + 0.95);
      ctx.closePath();
      ctx.fillStyle = `rgba(235, 240, 255, ${0.35 * (1 - share)})`;
      ctx.fill();
      break;
    }
    case 'ring':
      circle(ctx, fx.x, fx.y, (fx.r ?? 60) * (0.3 + 0.7 * share));
      ctx.lineWidth = 3 * (1 - share) + 0.5;
      ctx.strokeStyle = `rgba(140, 255, 170, ${0.8 * (1 - share)})`;
      ctx.stroke();
      break;
    case 'level':
      circle(ctx, fx.x, fx.y, 10 + 30 * share);
      ctx.lineWidth = 3;
      ctx.strokeStyle = `rgba(255, 215, 90, ${1 - share})`;
      ctx.stroke();
      break;
    case 'burst':
      circle(ctx, fx.x, fx.y, (fx.r ?? 30) * (0.5 + 0.5 * share));
      ctx.fillStyle = `rgba(255, 150, 60, ${0.45 * (1 - share)})`;
      ctx.fill();
      break;
    case 'fall':
      for (let i = 0; i < 7; i++) {
        const turn = i * 0.9;
        const reach = (fx.r ?? 12) * (0.6 + share * 1.4);
        circle(ctx, fx.x + Math.cos(turn) * reach, fx.y + Math.sin(turn) * reach * 0.6, 3.5 * (1 - share));
        ctx.fillStyle = `rgba(190, 180, 200, ${0.7 * (1 - share)})`;
        ctx.fill();
      }
      break;
    default:
      break;
  }
}

export function drawNumbers(ctx: Ctx, fx: Fx, fontSize: number) {
  const color = NUMBER_COLORS[fx.kind];
  if (!color || !fx.text) return;
  const share = fx.t / fx.life;
  ctx.globalAlpha = share < 0.7 ? 1 : 1 - (share - 0.7) / 0.3;
  ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = fontSize / 5;
  ctx.strokeStyle = 'rgba(10, 6, 14, 0.85)';
  const y = fx.y - share * 22;
  ctx.strokeText(fx.text, fx.x, y);
  ctx.fillStyle = color;
  ctx.fillText(fx.text, fx.x, y);
  ctx.globalAlpha = 1;
}
