import { beforeEach, describe, expect, it } from 'vitest';
import type { PotokData, PotokLiveMessage, PotokLiveProfile, PotokProfile } from './potok';
import { HOST_GRACE_MS, Room, type PlayerState, type RoomSdk } from './net';
import { DESCEND_MS, samePlace, type Member } from './game';
import { campLevel, centerOf, floorLevel, type Level } from './dungeon';
import type { SnapMsg } from './protocol';

// A live room in one process: what Potok's AppLive does, for pages that are
// Room instances. One row per profile, the sender never hears itself, the
// sender's other pages do. Messages wait in a queue until `flush`, as on the
// wire, where a page sends several before the first one arrives.
const queue: (() => void)[] = [];
function flush() {
  for (const deliver of queue.splice(0)) deliver();
}

class Hub {
  pages: Page[] = [];
  /** Who sent what, for counting. */
  log: { from: number; t: string }[] = [];

  here(): PotokLiveProfile[] {
    const rows = new Map<number, PotokLiveProfile>();
    for (const page of this.pages) {
      if (page.joined && page.profile) {
        rows.set(page.profile.id, { profile_id: page.profile.id, username: page.profile.username, profile_picture_url: '' });
      }
    }
    return [...rows.values()].sort((a, b) => a.username.localeCompare(b.username));
  }

  tell() {
    const profiles = this.here();
    for (const page of this.pages) if (page.joined) page.presence.forEach((listener) => listener(profiles));
  }
}

class Page implements RoomSdk {
  joined = false;
  presence = new Set<(profiles: PotokLiveProfile[]) => void>();
  messages = new Set<(message: PotokLiveMessage) => void>();
  hub: Hub;
  profile: PotokProfile | null;

  constructor(hub: Hub, id: number | null) {
    this.hub = hub;
    this.profile = id === null ? null : ({ id, username: `p${id}` } as PotokProfile);
    hub.pages.push(this);
  }

  getCurrentProfile = async () => this.profile;

  // Coming and going reach the others in order with the messages, as
  // through Potok's PubSub: a message sent before leaving arrives first.
  joinLive = async () => {
    this.joined = true;
    queue.push(() => this.hub.tell());
    return { ok: true as const, profiles: this.hub.here() };
  };

  leaveLive = async () => {
    this.joined = false;
    queue.push(() => this.hub.tell());
    return { ok: true as const };
  };

  broadcast = async (data: object | string) => {
    const copy = JSON.parse(JSON.stringify(data));
    const profile = this.profile!;
    this.hub.log.push({ from: profile.id, t: copy.t });
    expect(JSON.stringify(copy).length).toBeLessThan(4096);
    queue.push(() => {
      for (const page of this.hub.pages) {
        if (page === this || !page.joined) continue;
        page.messages.forEach((listener) => listener({ data: copy, profile_id: profile.id, username: profile.username }));
      }
    });
    return { ok: true as const };
  };

  onBroadcast = <T extends object = PotokData>(listener: (message: PotokLiveMessage<T>) => void) => {
    const each = listener as unknown as (message: PotokLiveMessage) => void;
    this.messages.add(each);
    return () => void this.messages.delete(each);
  };

  onPresence = (listener: (profiles: PotokLiveProfile[]) => void) => {
    this.presence.add(listener);
    return () => this.presence.delete(listener);
  };
}

// One clock for every page, as performance.now() is on a real page.
let time = 0;
const clock = () => time;
beforeEach(() => {
  time = 10_000;
  queue.length = 0;
});

/** A page in the test: its room, where its player stands, and the place it is in. */
type Player = { room: Room; id: number; at: { x: number; y: number }; vx: number; snaps: SnapMsg[] };

function levelOf(room: Room): Level {
  return room.game.phase === 'floor' ? floorLevel(room.game.seed, room.game.floor) : campLevel();
}

function state(p: Player): PlayerState {
  const g = p.room.game;
  return {
    r: g.phase === 'floor' ? g.run : '',
    f: g.phase === 'floor' ? g.floor : 0,
    x: Math.round(p.at.x),
    y: Math.round(p.at.y),
    vx: p.vx,
    vy: 0,
    o: 0,
    hp: 50,
    mh: 50,
    c: 'warrior',
    l: 1,
    s: 0,
    sk: 0,
    cp: 1,
  };
}

function member(p: Player): Member {
  const s = state(p);
  return { id: p.id, x: s.x, y: s.y, alive: true, run: s.r, floor: s.f, cp: 1 };
}

async function player(hub: Hub, id: number, at = campLevel().start): Promise<Player> {
  const room = new Room(new Page(hub, id), new AbortController().signal, clock);
  const p: Player = { room, id, at: { ...at }, vx: 0, snaps: [] };
  room.onSnap = (snap) => p.snaps.push(snap);
  room.snapshot = () => (room.game.phase === 'floor' ? { r: room.game.run, f: room.game.floor, dd: '', ms: [[0, 10, 10, 5, 1]], ev: [] } : null);
  expect(await room.join()).toBe('joined');
  flush();
  return p;
}

/** Time passing for every page: steps of 50 ms, everyone deciding (if host) and sending. */
function run(players: Player[], ms: number) {
  for (let passed = 0; passed < ms; passed += 50) {
    time += 50;
    for (const p of players) {
      p.room.step(time, 50, member(p), levelOf(p.room), true);
      p.room.send(time, state(p), []);
    }
    flush();
  }
}

describe('Room', () => {
  it('tells a guest and joins a member', async () => {
    const hub = new Hub();
    const guest = new Room(new Page(hub, null), new AbortController().signal, clock);
    expect(await guest.join()).toBe('guest');
    const p = await player(hub, 5);
    expect(p.room.players()).toEqual([5]);
  });

  it('makes the lowest id the host, and only the host tells the game', async () => {
    const hub = new Hub();
    const a = await player(hub, 7);
    const b = await player(hub, 3);
    run([a, b], 2000);
    expect(a.room.host()).toBe(3);
    expect(b.room.isHost()).toBe(true);
    expect(hub.log.filter((m) => m.t === 'g').every((m) => m.from === 3)).toBe(true);
  });

  it('goes down together when everyone stands on the portal, to the same floor', async () => {
    const hub = new Hub();
    const portal = centerOf(campLevel().exit!);
    const a = await player(hub, 1, portal);
    const b = await player(hub, 2, { x: portal.x + 8, y: portal.y });
    run([a, b], HOST_GRACE_MS + DESCEND_MS + 1000);
    expect(a.room.game.phase).toBe('floor');
    expect(samePlace(a.room.game, b.room.game)).toBe(true);
    expect(b.snaps.length).toBeGreaterThan(5);
    expect(a.snaps).toHaveLength(0);
  });

  it('goes on with the same floor when the host leaves, from what it handed over', async () => {
    const hub = new Hub();
    const portal = centerOf(campLevel().exit!);
    const a = await player(hub, 1, portal);
    const b = await player(hub, 2, portal);
    const c = await player(hub, 3, portal);
    run([a, b, c], HOST_GRACE_MS + DESCEND_MS + 1000);
    const floor = a.room.game;
    expect(floor.phase).toBe('floor');
    const start = levelOf(a.room).start;
    for (const p of [b, c]) p.at = { ...start };

    a.room.leave();
    const handed = b.snaps.length;
    flush();
    expect(b.snaps.length).toBe(handed + 1);
    run([b, c], HOST_GRACE_MS + 1500);
    expect(b.room.isHost()).toBe(true);
    expect(samePlace(b.room.game, floor)).toBe(true);
    expect(samePlace(c.room.game, floor)).toBe(true);
    expect(c.snaps.length).toBeGreaterThan(handed);
  });

  it('lets the newest page of a profile play; the older one watches', async () => {
    const hub = new Hub();
    const old = await player(hub, 4);
    run([old], 200);
    time += 5;
    const fresh = await player(hub, 4);
    fresh.room.mark = { p: fresh.room.mark.p, a: old.room.mark.a + 1 };
    run([old, fresh], 500);
    expect(old.room.active).toBe(false);
    expect(fresh.room.active).toBe(true);
    expect(fresh.room.isHost()).toBe(true);
    expect(old.room.others(time, 0.05).map((o) => o.mine)).toEqual([true]);

    old.room.claim();
    run([old, fresh], 500);
    expect(old.room.active).toBe(true);
    expect(fresh.room.active).toBe(false);
  });

  it('pays no heed to a member who is not in the room', async () => {
    const hub = new Hub();
    const a = await player(hub, 2);
    const outsider = new Page(hub, 1);
    let heard = 0;
    a.room.onPlayer = () => heard++;
    await outsider.broadcast({ t: 'g', p: 'x', a: 1, ph: 'floor', r: 'evil', f: 9, sd: 1, n: 1, c: 0, cf: 0, lf: 0, bd: 0, st: 0 });
    await outsider.broadcast({ t: 'p', p: 'x', a: 1, r: '', f: 0, x: 1, y: 1, vx: 0, vy: 0, o: 0, hp: 1, mh: 1, c: 'warrior', l: 1, s: 0, sk: 0, cp: 1, ev: [] });
    flush();
    expect(a.room.game.phase).toBe('camp');
    expect(heard).toBe(0);
  });

  it('sends ten player messages a second while moving, one standing, and the host about twenty in all', async () => {
    const hub = new Hub();
    const portal = centerOf(campLevel().exit!);
    const a = await player(hub, 1, portal);
    const b = await player(hub, 2, portal);
    run([a, b], HOST_GRACE_MS + DESCEND_MS + 1000);
    expect(a.room.game.phase).toBe('floor');

    const start = levelOf(a.room).start;
    a.at = { ...start };
    b.at = { ...start };
    hub.log.length = 0;
    b.vx = 100;
    for (let i = 0; i < 100; i++) {
      b.at.x = start.x + (i % 2);
      run([a, b], 50);
    }
    const seconds = 5;
    const fromB = hub.log.filter((m) => m.from === 2).length / seconds;
    const fromA = hub.log.filter((m) => m.from === 1).length / seconds;
    expect(fromB).toBeGreaterThanOrEqual(9);
    expect(fromB).toBeLessThanOrEqual(11);
    // The host: a player standing still (1/s), snapshots (10/s), the game (1/s).
    expect(fromA).toBeGreaterThanOrEqual(10);
    expect(fromA).toBeLessThanOrEqual(13);
  });
});
