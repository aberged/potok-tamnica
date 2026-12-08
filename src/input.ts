// What the player asks for: keys to move, the mouse to aim and strike, and
// on a phone a joystick under the left thumb and buttons under the right.

import { limit, type Point, type Steer } from './geometry';
import type { Input } from './player';

const MOVE: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  KeyW: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
};

const SKILL_KEYS = new Set(['Space', 'KeyK']);
const POTION_KEYS = new Set(['KeyQ', 'Digit1']);
const ACT_KEYS = new Set(['KeyE', 'KeyF']);
const ATTACK_KEYS = new Set(['KeyJ']);

/** A finger this far (CSS px) from where it went down is full speed. */
const STICK_REACH = 46;
const STICK_DEAD = 6;

export type Stick = { from: Point; to: Point };
export type Button = 'attack' | 'skill' | 'potion' | 'act';

export class Controls {
  /** A finger's joystick, in CSS px over the stage, for drawing it. */
  stick: Stick | null = null;
  /** Fingers play: aim for the player, show the buttons. A phone starts so, then the last input decides. */
  touch = matchMedia('(pointer: coarse)').matches;
  /** Called on a key or a touch: not on a mouse click, which only gives a framed page the keys. */
  onInput: () => void = () => {};
  /** E was pressed (not held): open what is near (the smith, the statue). */
  onAct: () => void = () => {};

  private keys = new Set<string>();
  private mouse: Point | null = null;
  private mouseDown = false;
  private finger: number | null = null;
  private held = new Set<Button>();
  private pressed = new Set<Button>();
  private stage: HTMLElement;

  constructor(stage: HTMLElement) {
    this.stage = stage;
    const options = potok.eventListenerOptions;

    window.addEventListener('keydown', (event) => {
      const code = event.code;
      const known = code in MOVE || SKILL_KEYS.has(code) || POTION_KEYS.has(code) || ACT_KEYS.has(code) || ATTACK_KEYS.has(code);
      if (!known) return;
      // Typing into the HUD's own fields is not playing.
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      event.preventDefault();
      this.touch = false;
      this.onInput();
      if (event.repeat) return;
      this.keys.add(code);
      if (SKILL_KEYS.has(code)) this.pressed.add('skill');
      if (POTION_KEYS.has(code)) this.pressed.add('potion');
      if (ACT_KEYS.has(code)) this.onAct();
    }, options);
    window.addEventListener('keyup', (event) => this.keys.delete(event.code), options);
    window.addEventListener('blur', () => this.release(), options);

    stage.addEventListener('pointerdown', (event) => this.down(event), options);
    stage.addEventListener('pointermove', (event) => this.move(event), options);
    stage.addEventListener('pointerup', (event) => this.up(event), options);
    stage.addEventListener('pointercancel', (event) => this.up(event), options);
    stage.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse') this.mouse = null;
    }, options);
    stage.addEventListener('contextmenu', (event) => event.preventDefault(), options);
  }

  /** Nothing held any more: a window that lost focus never hears the key go up. */
  release() {
    this.keys.clear();
    this.mouseDown = false;
    this.finger = null;
    this.stick = null;
    this.held.clear();
  }

  /** The HUD's buttons, for fingers. */
  press(button: Button, down: boolean) {
    this.touch = true;
    this.onInput();
    if (down) {
      this.held.add(button);
      this.pressed.add(button);
      if (button === 'act') this.onAct();
    } else {
      this.held.delete(button);
    }
  }

  /** The mouse on the screen, in client px, for the aim. */
  pointer(): Point | null {
    return this.touch ? null : this.mouse;
  }

  private down(event: PointerEvent) {
    // Buttons and cards over the game are for tapping, not playing.
    if (event.target instanceof Element && event.target.closest('button, a, input, select, [data-no-steer]')) return;

    // A click is how a framed page gets the keys, so only a key ends the
    // hint for the mouse: it is the keys the hint teaches.
    if (event.pointerType === 'mouse') {
      this.touch = false;
      this.mouse = { x: event.clientX, y: event.clientY };
      if (event.button === 0) this.mouseDown = true;
      if (event.button === 2) this.pressed.add('skill');
      this.stage.setPointerCapture(event.pointerId);
      return;
    }

    this.touch = true;
    this.onInput();
    if (this.finger !== null) return;
    this.finger = event.pointerId;
    const box = this.stage.getBoundingClientRect();
    const at = { x: event.clientX - box.left, y: event.clientY - box.top };
    this.stick = { from: at, to: at };
    this.stage.setPointerCapture(event.pointerId);
  }

  private move(event: PointerEvent) {
    if (event.pointerType === 'mouse') {
      this.mouse = { x: event.clientX, y: event.clientY };
      return;
    }
    if (event.pointerId !== this.finger || !this.stick) return;
    const box = this.stage.getBoundingClientRect();
    this.stick = { ...this.stick, to: { x: event.clientX - box.left, y: event.clientY - box.top } };
  }

  private up(event: PointerEvent) {
    if (event.pointerType === 'mouse') {
      if (event.button === 0) this.mouseDown = false;
      return;
    }
    if (event.pointerId !== this.finger) return;
    this.finger = null;
    this.stick = null;
  }

  private steer(): Steer {
    if (this.keys.size > 0) {
      let x = 0;
      let y = 0;
      for (const code of this.keys) {
        const step = MOVE[code];
        if (!step) continue;
        x += step.x;
        y += step.y;
      }
      if (x !== 0 || y !== 0) return limit({ x, y });
    }
    if (this.stick) {
      const dx = this.stick.to.x - this.stick.from.x;
      const dy = this.stick.to.y - this.stick.from.y;
      if (Math.hypot(dx, dy) < STICK_DEAD) return { x: 0, y: 0 };
      return limit({ x: dx / STICK_REACH, y: dy / STICK_REACH });
    }
    return { x: 0, y: 0 };
  }

  /** What is asked for now; a skill or potion asked for once is used once. */
  read(aim: number | null): Input {
    const input: Input = {
      move: this.steer(),
      aim,
      attack: this.mouseDown || this.held.has('attack') || [...ATTACK_KEYS].some((code) => this.keys.has(code)),
      skill: this.pressed.has('skill'),
      potion: this.pressed.has('potion'),
      act: this.held.has('act') || [...ACT_KEYS].some((code) => this.keys.has(code)),
    };
    this.pressed.clear();
    return input;
  }
}
