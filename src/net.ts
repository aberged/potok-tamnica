// The game's side of the app's live room: who is there, what they send, and
// what this page sends. Nothing goes through Potok but `broadcast`, so every
// page keeps its own picture of the room, the host's game and its monsters.

import type { PotokLiveMessage, PotokLiveProfile, PotokSdk } from './potok';
import { decideGame, inCamp, samePlace, tickGame, type Game, type Member } from './game';
import type { Level } from './dungeon';
import type { Body } from './geometry';
import {
  gameMessage,
  gameOf,
  newer,
  readMessage,
  type GameMsg,
  type PageMark,
  type PlayerEvent,
  type PlayerMsg,
  type SnapMsg,
} from './protocol';
import { randomId } from './rng';

/** While moving or acting, a player says where they are this often: ten a second, the rest is guessed. */
export const PLAYER_EVERY_MS = 100;
/** Frames come every 16.7 ms at 60 Hz, so six of them may add up to just under 100. */
const SEND_SLACK_MS = 6;
/** Standing still, once a second, so a newcomer sees everyone. */
export const STILL_EVERY_MS = 1_000;
/** The host's monsters, ten a second while on a floor. */
export const SNAP_EVERY_MS = 100;
/** The host repeats the game this often, for whoever came in late. */
export const GAME_EVERY_MS = 1_000;
/** A new host waits this long for the old host's game before going on from its own. */
export const HOST_GRACE_MS = 1_500;
/** A guess runs ahead of the last message at most this long. */
const PREDICT_MS = 200;
/** How quickly a drawn player catches up with where they probably are (per second). */
const SMOOTHING = 12;
/** Further than this, a drawn player jumps rather than glides. */
const SNAP_DISTANCE = 160;

export type JoinResult = 'joined' | 'guest' | 'not_a_member' | 'unavailable' | 'failed';

/** This page's player, as it tells the others: a player message without its mark and events. */
export type PlayerState = Omit<PlayerMsg, 'p' | 'a' | 't' | 'ev'>;

/** The host's monsters, as it tells the others: a snapshot without its mark. */
export type SnapState = Omit<SnapMsg, 'p' | 'a' | 't'>;

type Remote = {
  mark: PageMark | null;
  last: PlayerMsg | null;
  heardAt: number;
  /** Where they are drawn: glides toward where they probably are. */
  shown: Body | null;
};

/** Someone else in the room (or this profile's playing page, seen from a watching one). */
export type Other = { profile: PotokLiveProfile; body: Body; state: PlayerMsg; mine: boolean };

/** The calls the room needs: `window.potok` on the page, a stand-in in tests. */
export type RoomSdk = Pick<
  PotokSdk,
  'getCurrentProfile' | 'joinLive' | 'leaveLive' | 'broadcast' | 'onBroadcast' | 'onPresence'
>;

function glide(shown: Body | null, target: Body, dtSeconds: number): Body {
  if (!shown || Math.hypot(shown.x - target.x, shown.y - target.y) > SNAP_DISTANCE) return target;
  const share = 1 - Math.exp(-dtSeconds * SMOOTHING);
  return {
    x: shown.x + (target.x - shown.x) * share,
    y: shown.y + (target.y - shown.y) * share,
    vx: target.vx,
    vy: target.vy,
  };
}

export class Room {
  /** This page: a random id, and when it came in. The latest page of a profile plays. */
  mark: PageMark = { p: randomId(12), a: Date.now() };
  meId: number | null = null;
  profiles: PotokLiveProfile[] = [];
  game: Game = inCamp();
  /** False while another page of the same profile plays: this one only watches. */
  active = true;
  joined = false;
  /** Messages this page has sent, by kind, for checks. */
  sent = { p: 0, m: 0, g: 0 };

  /** Something the HUD shows changed: who is there, the phase, or who plays. */
  onChange: () => void = () => {};
  /** The game changed: a new place, a countdown, the guardian's fall. */
  onGame: (game: Game, before: Game) => void = () => {};
  /** A player's message, with what they did. `mine` for this profile's playing page. */
  onPlayer: (from: number, message: PlayerMsg, mine: boolean) => void = () => {};
  /** The host's monsters. */
  onSnap: (message: SnapMsg) => void = () => {};
  /** The host's monsters to send now, or null. */
  snapshot: () => SnapState | null = () => null;
  /** Keeps a guessed position out of the walls. */
  collide: (body: Body) => Body = (body) => body;

  private remotes = new Map<number, Remote>();
  /** The page of this profile that plays, while this one watches. */
  private mirror: Remote = { mark: null, last: null, heardAt: 0, shown: null };
  private latestOther: PageMark | null = null;
  private wasHost = false;
  private hostSince = 0;
  /** This page decided as the host: it has a game to hand over. */
  private decided = false;
  private gameHeardAt = -Infinity;
  private gameDirty = false;
  private playerSentAt = -Infinity;
  private snapSentAt = -Infinity;
  private gameSentAt = -Infinity;
  private sentState: PlayerState | null = null;
  private warned = new Set<string>();
  private sdk: RoomSdk;
  private signal: AbortSignal;
  /** The same clock as the `now` the loop passes in: `performance.now()` on the page. */
  private clock: () => number;

  constructor(
    sdk: RoomSdk = window.potok,
    signal: AbortSignal = potok.abortController.signal,
    clock: () => number = () => performance.now(),
  ) {
    this.sdk = sdk;
    this.signal = signal;
    this.clock = clock;
  }

  async join(): Promise<JoinResult> {
    const profile = await this.sdk.getCurrentProfile();
    if (!profile) return 'guest';
    this.meId = profile.id;

    // Listeners first: joinLive tells onPresence too.
    const stops = [
      this.sdk.onPresence((profiles) => this.presence(profiles)),
      this.sdk.onBroadcast((message) => this.receive(message)),
    ];
    this.signal.addEventListener('abort', () => stops.forEach((stop) => stop()), { once: true });

    const reply = await this.sdk.joinLive();
    if (!reply.ok) {
      if (reply.error === 'not_a_member' || reply.error === 'unavailable') return reply.error;
      return reply.error === 'forbidden' ? 'guest' : 'failed';
    }

    this.joined = true;
    this.presence(reply.profiles);
    return 'joined';
  }

  players(): number[] {
    return this.profiles.map((profile) => profile.profile_id);
  }

  /** The host: the lowest profile id in the room. Every page works it out from the same list. */
  host(): number | null {
    const players = this.players();
    return players.length === 0 ? null : Math.min(...players);
  }

  isHost(): boolean {
    return this.active && this.joined && this.meId !== null && this.host() === this.meId;
  }

  /** Back to playing on this page; the other page of the same profile goes to watching. */
  claim(): PlayerMsg | null {
    this.mark = { p: this.mark.p, a: Math.max(Date.now(), (this.latestOther?.a ?? 0) + 1) };
    this.active = true;
    this.playerSentAt = -Infinity;
    this.gameDirty = true;
    this.hostChanged(this.clock());
    this.onChange();
    return this.mirror.last;
  }

  /**
   * Out of the room while the page is not on screen: a hidden page sends
   * nothing, so as the host it would stop the monsters, and as a player it
   * would stand still to be beaten. The others hear it leave. The game stays,
   * for coming back to; the host's game wins then.
   */
  leave() {
    if (!this.joined) return;
    this.hostChanged(this.clock(), true);
    this.joined = false;
    this.profiles = [];
    this.remotes.clear();
    this.gameHeardAt = -Infinity;
    this.wasHost = false;
    this.onChange();
    void this.sdk.leaveLive();
  }

  /** Back on screen: in again, and this page plays, as it is the one being looked at. */
  async rejoin(): Promise<JoinResult> {
    if (this.joined || this.meId === null) return this.joined ? 'joined' : 'guest';
    this.claim();
    const reply = await this.sdk.joinLive();
    if (!reply.ok) return reply.error === 'not_a_member' || reply.error === 'unavailable' ? reply.error : 'failed';
    this.joined = true;
    this.presence(reply.profiles);
    return 'joined';
  }

  /** The host picks the floor the next descent starts at. */
  setStart(floor: number) {
    if (!this.isHost() || this.game.phase !== 'camp') return;
    const before = this.game;
    this.game = { ...this.game, start: Math.max(0, Math.round(floor)) };
    this.gameDirty = true;
    this.onGame(this.game, before);
    this.onChange();
  }

  private presence(profiles: PotokLiveProfile[]) {
    // Late news from before leaving; joining tells the room again anyway.
    if (!this.joined) return;
    this.profiles = [...profiles].sort((a, b) => a.profile_id - b.profile_id);
    const here = new Set(this.players());
    for (const id of this.remotes.keys()) if (!here.has(id)) this.remotes.delete(id);
    for (const id of here) {
      if (id !== this.meId && !this.remotes.has(id)) {
        this.remotes.set(id, { mark: null, last: null, heardAt: 0, shown: null });
      }
    }

    // Someone came or went: tell where this page is and what the game is,
    // now rather than at the next repeat, for the newcomer.
    this.playerSentAt = -Infinity;
    this.snapSentAt = -Infinity;
    this.gameDirty = true;
    this.hostChanged(this.clock());
    this.onChange();
  }

  /**
   * Keeps track of becoming the host. A page that stops being the host (a
   * lower id came, a newer page of its profile, or it leaves) hands the game
   * and the monsters over first, so the new host goes on with the same floor.
   */
  private hostChanged(now: number, leaving = false) {
    const host = !leaving && this.isHost();
    if (host && !this.wasHost) {
      this.hostSince = now;
      this.decided = false;
    }
    if (!host && this.wasHost && this.joined && this.decided) {
      this.broadcast('g', gameMessage(this.mark, this.game));
      const snap = this.game.phase === 'floor' ? this.snapshot() : null;
      if (snap) this.broadcast('m', { t: 'm', p: this.mark.p, a: this.mark.a, ...snap });
    }
    this.wasHost = host;
  }

  private receive(message: PotokLiveMessage) {
    if (!this.joined) return;
    const from = message.profile_id;
    // A member may send without being in the room: only those here play.
    if (!this.profiles.some((profile) => profile.profile_id === from)) return;
    const data = readMessage(message.data);
    if (!data) return;
    const mark: PageMark = { p: data.p, a: data.a };
    const now = this.clock();

    if (from === this.meId) {
      // Another page of this profile. The one that came in later plays.
      if (!newer(mark, this.mark)) {
        // An older page that was the host, handing over before it goes quiet.
        if (data.t !== 'p' && this.isHost() && !this.deciding(now)) this.fromHost(data, now);
        return;
      }
      if (!this.latestOther || newer(mark, this.latestOther)) this.latestOther = mark;
      if (this.active) {
        this.active = false;
        this.hostChanged(now);
        this.onChange();
      }
      this.take(this.mirror, data, mark, now, from, true);
      return;
    }

    const remote = this.remotes.get(from);
    if (remote) this.take(remote, data, mark, now, from, false);
  }

  private take(remote: Remote, data: PlayerMsg | SnapMsg | GameMsg, mark: PageMark, now: number, from: number, mine: boolean) {
    // An older page of the same person, still talking before it heard the new one.
    if (remote.mark && remote.mark.p !== mark.p && newer(remote.mark, mark)) return;
    remote.mark = mark;

    if (data.t === 'p') {
      remote.last = data;
      remote.heardAt = now;
      this.onPlayer(from, data, mine);
      return;
    }
    // The host's game and monsters; or, while this page has just become the
    // host and does not decide yet, those the one before hands over.
    if (this.isHost() ? !this.deciding(now) : from === this.host()) this.fromHost(data, now);
  }

  private fromHost(data: SnapMsg | GameMsg, now: number) {
    if (data.t === 'm') {
      this.onSnap(data);
      return;
    }
    const before = this.game;
    this.game = gameOf(data);
    this.gameHeardAt = now;
    this.onGame(this.game, before);
    if (!samePlace(before, this.game) || before.countFor !== this.game.countFor || before.bossDown !== this.game.bossDown) {
      this.onChange();
    }
  }

  /**
   * The host decides and tells. A new host goes on with the game it heard;
   * with none, it gives the old host a moment to hand it over before going on
   * from its own, and says nothing meanwhile.
   */
  deciding(now: number = this.clock()): boolean {
    if (!this.isHost()) return false;
    return now - this.gameHeardAt < GAME_EVERY_MS * 2 || now - this.hostSince >= HOST_GRACE_MS;
  }

  /** Everyone playing, as the host sees them: this page's player and the others' last word, guessed forward. */
  members(now: number, own: Member | null): Member[] {
    const members: Member[] = [];
    if (own && this.active && this.meId !== null) members.push(own);
    for (const [id, remote] of this.remotes) {
      const last = remote.last;
      if (!last) continue;
      const body = this.guess(last, now - remote.heardAt);
      members.push({ id, x: body.x, y: body.y, alive: last.s === 0, run: last.r, floor: last.f, cp: last.cp });
    }
    return members;
  }

  private guess(last: PlayerMsg, ageMs: number): Body {
    const seconds = Math.min(Math.max(ageMs, 0), PREDICT_MS) / 1000;
    if (last.s === 1) return { x: last.x, y: last.y, vx: 0, vy: 0 };
    return this.collide({ x: last.x + last.vx * seconds, y: last.y + last.vy * seconds, vx: last.vx, vy: last.vy });
  }

  /** One step of time. The host also decides, from where it sees everyone. */
  step(now: number, dtMs: number, own: Member | null, level: Level, bossAlive: boolean) {
    const before = this.game;
    this.game = tickGame(this.game, dtMs);

    if (this.meId !== null && this.deciding(now)) {
      this.decided = true;
      const decision = decideGame(this.game, this.members(now, own), level, bossAlive);
      this.game = decision.game;
      if (decision.changed) {
        this.gameDirty = true;
        this.onGame(this.game, before);
        this.onChange();
      }
    }
  }

  /**
   * Tells the room where this page's player is and what it did (`events`;
   * true when they went out), and from the host the monsters and the game.
   */
  send(now: number, own: PlayerState | null, events: readonly PlayerEvent[]): boolean {
    if (!this.joined || !this.active) return false;
    let went = false;

    if (own) {
      const last = this.sentState;
      const moving = Math.hypot(own.vx, own.vy) > 1;
      const changed =
        !last ||
        last.x !== own.x ||
        last.y !== own.y ||
        last.hp !== own.hp ||
        last.mh !== own.mh ||
        last.s !== own.s ||
        last.sk !== own.sk ||
        last.l !== own.l ||
        last.f !== own.f ||
        last.r !== own.r ||
        last.c !== own.c ||
        last.cp !== own.cp;
      const since = now - this.playerSentAt;
      if (((moving || changed || events.length > 0) && since >= PLAYER_EVERY_MS - SEND_SLACK_MS) || since >= STILL_EVERY_MS) {
        this.sentState = own;
        this.playerSentAt = now;
        this.broadcast('p', { t: 'p', p: this.mark.p, a: this.mark.a, ...own, ev: events.slice(0, 24) });
        went = true;
      }
    }

    if (this.deciding(now)) {
      if (this.game.phase === 'floor' && now - this.snapSentAt >= SNAP_EVERY_MS - SEND_SLACK_MS) {
        const snap = this.snapshot();
        if (snap) {
          this.snapSentAt = now;
          this.broadcast('m', { t: 'm', p: this.mark.p, a: this.mark.a, ...snap });
        }
      }
      if (this.gameDirty || now - this.gameSentAt >= GAME_EVERY_MS) {
        this.gameDirty = false;
        this.gameSentAt = now;
        this.broadcast('g', gameMessage(this.mark, this.game));
      }
    }

    return went;
  }

  private broadcast(kind: 'p' | 'm' | 'g', message: object) {
    this.sent[kind] += 1;
    void this.sdk.broadcast(message).then((reply) => {
      // Over the limit the next message soon says the same: skip it.
      if (reply.ok || reply.error === 'rate_limited' || this.warned.has(reply.error)) return;
      this.warned.add(reply.error);
      console.warn('tamnica: broadcast', reply.error);
    });
  }

  /** Everyone else to draw, where they are now, glided; and this profile's playing page, when this one watches. */
  others(now: number, dtSeconds: number): Other[] {
    const out: Other[] = [];
    for (const profile of this.profiles) {
      const mine = profile.profile_id === this.meId;
      if (mine && this.active) continue;
      const remote = mine ? this.mirror : this.remotes.get(profile.profile_id);
      if (!remote?.last) continue;
      remote.shown = glide(remote.shown, this.guess(remote.last, now - remote.heardAt), dtSeconds);
      out.push({ profile, body: remote.shown, state: remote.last, mine });
    }
    return out;
  }
}
