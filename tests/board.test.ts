// @ts-expect-error only while testing
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forget, handle } from '../server/worker';
// @ts-expect-error plain JavaScript
import { database } from '../server/local-db.mjs';

/** The game's side of the leaderboard together with the real server, a net that can break, and a clock that the test turns. */
type Device = Map<string, string>;
let env: any, held: Promise<void> | null = null, net: (path: string) => 'on' | 'off' | 'lost' | number, asked: string[];
// @ts-expect-error only while testing
const HOUR = 3600e3, breath = () => new Promise((go) => setImmediate(go));
const on = (kept: Device) => vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
/** Opens the game on a device: everything that is not kept there is new. */
const open = async (kept: Device = new Map()) => {
  on(kept); vi.resetModules(); const { Board } = await import('../src/game/board'), { best, runs, reportDistance } = await import('../src/game/settings'), board = new Board();
  /** Everything that is under way has come to its end, however slow this computer is just now. */
  const quiet = async () => { const b = board as any; do { for (let i = 0; i < 12; i++) await breath(); await b.pass?.catch(() => {}); await b.sending; } while (b.sending); };
  /** The clock goes on in small steps, so that an answer never comes hours after its question. */
  const wait = async (ms: number) => { await quiet(); for (let left = ms; left > 0; ) { const step = vi.getTimerCount() ? Math.min(left, 20e3) : left; left -= step; await vi.advanceTimersByTimeAsync(step); await quiet(); } };
  /** One run as the game does it: src/main.ts. Gives back whether it was a new best. */
  const run = async (metres: number, seconds = metres / 20, on?: () => void) => { board.begin(); await quiet(); await wait(seconds * 1000); on?.(); const record = reportDistance(metres, 7); await board.send(); return record; };
  return { board, best, runs, kept, quiet, wait, run };
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: 1.8e12 }); env = database(':memory:'); forget(); net = () => 'on'; asked = []; held = null;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.split('/api/')[1], how = net(path), shut = path === 'start' ? null : held; asked.push(path); if (how === 'off') throw new TypeError('no net');
    if (typeof how === 'number') return new Response('{"error":"The leaderboard rests for a moment. Try again later"}', { status: how, headers: { 'content-type': 'application/json' } });
    const r = await handle(new Request(url, { ...init, headers: { origin: 'app://game' } }), env); await shut; if (how === 'lost') throw new TypeError('answer lost'); return r;
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
/** From now on the server hears everything, but its answers come only when the gate is opened. */
const gate = () => { let go = () => {}; held = new Promise((r) => { go = () => { held = null; r(); }; }); return () => go(); };
/** Waits until the server has been asked for it, and has had time to do it. */
const until = async (path: string) => { while (asked.at(-1) !== path) await breath(); for (let i = 0; i < 9; i++) await breath(); };
const list = () => env.raw.prepare('SELECT name, metres FROM players WHERE metres > 0 ORDER BY metres DESC').all().map((r: any) => `${r.name} ${r.metres}`);
const names = () => env.raw.prepare('SELECT name FROM players ORDER BY id').all().map((r: any) => r.name);

describe('a run', () => {
  it.each([[200, 20], [1400, 70], [6000, 150]])('of %i m is on the list as soon as it ends, the very first too', async (metres, seconds) => {
    const g = await open(); expect(await g.board.claim('Runner')).toBeNull(); expect(await g.run(metres, seconds)).toBe(true);
    expect(list()).toEqual([`Runner ${metres}`]); expect(g.board.sent).toEqual({ metres, rank: 1 }); expect(g.board.waits).toBe(false); expect(await g.board.top()).toEqual([{ name: 'Runner', metres, style: 7 }]);
  });
  it('would be taken for a lie if the game did not say when it began', async () => {
    const g = await open(); await g.board.claim('Runner'); await g.quiet(); const { reportDistance } = await import('../src/game/settings'); reportDistance(1400); await g.board.send(); expect(list()).toEqual([]); expect(g.board.waits).toBe(true);
    const main = readFileSync('src/main.ts', 'utf8').replace(/^\s*\/\/.*$/gm, ''), start = main.match(/const start = \(\) => \{.*?\r?\n  \};/s)![0]; expect(start).toContain('board.begin();'); expect(start.indexOf('count();')).toBeLessThan(start.indexOf('game.begin(')); expect(main.match(/const home = .*/)![0]).toMatch(/\{ count\(\);/);
  });
  it('arrives by itself when the net was gone at its start', async () => {
    const g = await open(); await g.board.claim('Runner'); net = () => 'off'; await g.run(5000, 200, () => { net = () => 'on'; }); expect(list()).toEqual([]);
    await g.wait(60e3); expect(list()).toEqual([]); await g.wait(60e3); expect(list()).toEqual(['Runner 5000']); expect(g.board.sent.rank).toBe(1);
  });
  it('arrives by itself when the net was gone at its end', async () => {
    const g = await open(); await g.board.claim('Runner'); await g.run(5000, 200, () => { net = () => 'off'; }); expect(list()).toEqual([]); net = () => 'on'; await g.wait(61e3); expect(list()).toEqual(['Runner 5000']);
  });
  it('waits for the next visit, and short visits add up', async () => {
    const kept: Device = new Map(); let g = await open(kept); await g.board.claim('Runner'); net = () => 'off'; await g.run(6000, 200); net = () => 'on'; clearTimeout((g.board as any).timer);
    for (let visit = 0; visit < 3; visit++) { g = await open(kept); await g.board.send(); await g.wait(50e3); clearTimeout((g.board as any).timer); } expect(list()).toEqual(['Runner 6000']);
  });
  it.each([16, 19.9, 21, 23.8])('counts at once although the page has been open for %f hours', async (hours) => {
    const g = await open(); await g.board.claim('Runner'); await g.run(500); await g.wait((hours - 0.05) * HOUR); await g.run(7000, 600); expect(list()).toEqual(['Runner 7000']);
  });
  it.each([21, 25, 48])('counts although the computer slept for %i hours in the middle of it', async (hours) => {
    const g = await open(); await g.board.claim('Runner'); await g.run(7000, hours * 3600); await g.wait(180e3); expect(list()).toEqual(['Runner 7000']);
  });
  it('is not lost when the server rests, and it is not asked all the time', async () => {
    const g = await open(); await g.board.claim('Runner'); await g.quiet(); net = () => 503; await g.run(3000); asked = []; await g.wait(10 * HOUR); expect(asked.length).toBeLessThan(30); net = () => 'on'; await g.wait(31 * 60e3); expect(list()).toEqual(['Runner 3000']);
  });
  it('that is worse changes nothing', async () => { const g = await open(); await g.board.claim('Runner'); await g.run(3000); asked = []; expect(await g.run(900)).toBe(false); expect(asked).toEqual([]); expect(list()).toEqual(['Runner 3000']); });
  it('that got better while the last one was on its way is sent too', async () => {
    const g = await open(); await g.board.claim('Runner'); await g.run(400, 300); const { reportDistance } = await import('../src/game/settings'); reportDistance(2000); const first = g.board.send(); reportDistance(2500); await Promise.all([first, g.board.send()]); expect(list()).toEqual(['Runner 2500']);
  });
});

describe('a name', () => {
  it('moves to another device with its code, and brings its best run along', async () => {
    const a = await open(); await a.board.claim('Runner'); await a.run(3000); const code = a.board.me!.code!;
    const b = await open(); expect(await b.board.claim('runner')).toBe('This name is already taken'); expect(await b.board.back('Runner', 'AAAA-AAAA-AAAA')).toMatch('do not belong together'); expect(await b.board.back('runner', code.toLowerCase().replaceAll('-', '.'))).toBeNull();
    expect(b.board.me).toEqual({ name: 'Runner', code }); expect(b.best.distance).toBe(3000); expect(b.board.sent).toEqual({ metres: 3000, rank: 1 }); expect(await b.run(900)).toBe(false); expect(await b.run(4000)).toBe(true); expect(list()).toEqual(['Runner 4000']);
    // The first device learns of it with its next best.
    on(a.kept); await a.run(3500); expect(a.best.distance).toBe(4000); expect(list()).toEqual(['Runner 4000']);
  });
  it('is not taken from its own player by asking twice', async () => {
    net = () => 'off'; const g = await open(); expect(await g.board.claim('Runner')).toBeNull(); await g.quiet(); await g.run(3000, 150, () => { net = () => 'on'; });
    expect(await Promise.all([g.board.send(), g.board.send(), g.board.send()])).toEqual([null, null, null]); await g.wait(120e3); expect(names()).toEqual(['Runner']); expect(list()).toEqual(['Runner 3000']);
  });
  it('is not lost when the answer of the server gets lost, not even if the game is closed', async () => {
    net = (path) => (path === 'name' ? 'lost' : 'on'); const kept: Device = new Map(), g = await open(kept); expect(await g.board.claim('Runner')).toBeNull(); await g.quiet(); clearTimeout((g.board as any).timer); expect(g.board.me!.code).toBeUndefined();
    net = () => 'on'; const again = await open(kept); expect(await again.board.send()).toBeNull(); expect(again.board.me!.code).toMatch(/^.{4}-.{4}-.{4}$/); expect(names()).toEqual(['Runner']); await again.run(1000); expect(list()).toEqual(['Runner 1000']);
  });
  it('chosen without the net is refused later in words if it is taken or rude', async () => {
    const first = await open(); await first.board.claim('Runner'); await first.quiet();
    for (const [name, words, other] of [['Runner', 'This name is already taken', 'Second'], ['Admin1', 'Please choose another name', 'Third']]) {
      net = () => 'off'; const g = await open(); expect(await g.board.claim(name)).toBeNull(); await g.quiet(); await g.run(2000); net = () => 'on'; expect(await g.board.send()).toBe(words); expect(await g.board.claim(other)).toBeNull(); await g.quiet(); await g.wait(60e3); clearTimeout((g.board as any).timer);
    }
    expect(list()).toEqual(['Second 2000', 'Third 2000']);
  });
  it('that the server has forgotten is asked for again', async () => {
    const g = await open(); await g.board.claim('Runner'); await g.run(1000); env.raw.exec('DELETE FROM players'); await g.run(2000); expect(list()).toEqual(['Runner 2000']);
  });
  it('of somebody else does not get the runs of the one before', async () => {
    const g = await open(); await g.board.claim('First'); await g.run(5000); expect(await g.board.claim('Second')).toBeNull(); await g.quiet(); expect(g.best.distance).toBe(0); expect(g.runs).toEqual([]);
    expect(list()).toEqual(['First 5000']); expect(await g.run(800)).toBe(true); expect(list()).toEqual(['First 5000', 'Second 800']); expect(g.board.sent.rank).toBe(2);
  });
  it('chosen after the first runs gets them', async () => { const g = await open(); await g.run(1400); expect(asked).toEqual(['start']); expect(await g.board.claim('Runner')).toBeNull(); await g.quiet(); expect(list()).toEqual(['Runner 1400']); });
});

describe('somebody else plays', () => {
  it('and the run of the one before still arrives, under the right name', async () => {
    const kept: Device = new Map(), g = await open(kept); await g.board.claim('First'); net = (path) => (path === 'run' || path === 'start' ? 'off' : 'on'); await g.run(5000, 200); expect(await g.board.claim('Second')).toBeNull(); await g.quiet(); expect(g.best.distance).toBe(0);
    clearTimeout((g.board as any).timer); net = () => 'on'; const again = await open(kept); again.board.begin(); await again.board.send(); await again.wait(120e3); expect(list()).toEqual(['First 5000']); await again.run(700); expect(list()).toEqual(['First 5000', 'Second 700']); expect(JSON.parse(kept.get('owed')!)).toEqual([]);
  });
  it('and comes back to a run that was still waiting', async () => {
    const g = await open(); await g.board.claim('First'); const { code } = g.board.me!; net = (path) => (path === 'run' ? 503 : 'on'); await g.run(5000, 200); await g.board.claim('Second'); await g.quiet(); expect(await g.board.back('First', code!)).toBeNull(); expect(g.best.distance).toBe(5000);
    net = () => 'on'; await g.wait(31 * 60e3); expect(list()).toEqual(['First 5000']); expect(g.board.waits).toBe(false);
  });
  it('only if the server says so: without the net nobody loses a name for one that may be taken', async () => {
    const g = await open(); await g.board.claim('First'); await g.run(1000); const me = g.board.me; net = () => 'off'; expect(await g.board.claim('Second')).toContain('only First can play here'); expect(g.board.me).toEqual(me); expect(g.best.distance).toBe(1000);
  });
  it('while an answer is still on its way: it does not count for the new one', async () => {
    const g = await open(); await g.board.claim('First'); g.board.begin(); await g.quiet(); await g.wait(200e3); const { reportDistance } = await import('../src/game/settings'); reportDistance(3000);
    asked = []; const go = gate(), sends = g.board.send(); await until('run'); held = null; expect(await g.board.claim('Second')).toBeNull(); go(); await sends; await g.quiet();
    expect(g.board.me!.name).toBe('Second'); expect(g.board.sent.metres).toBe(0); await g.run(800); expect(list()).toEqual(['First 3000', 'Second 800']);
  });
  it('in another window: the answer does not count for them either', async () => {
    const kept: Device = new Map(), a = await open(kept); await a.board.claim('First'); await a.quiet(); const b = await open(kept); a.board.begin(); await a.quiet(); await a.wait(200e3); a.best.distance = 3000; kept.set('best', '3000');
    asked = []; const go = gate(), sends = a.board.send(); await until('run'); held = null; expect(await b.board.claim('Second')).toBeNull(); await b.quiet(); go(); await sends; await a.quiet();
    expect(JSON.parse(kept.get('me')!).name).toBe('Second'); expect(JSON.parse(kept.get('sent')!).metres).toBe(0); expect(a.board.me!.name).toBe('Second'); expect(list()).toEqual(['First 3000']);
  });
  it('not if the question was left before the answer came', async () => {
    const g = await open(); await g.board.claim('First'); await g.quiet(); asked = []; const go = gate(), asks = g.board.claim('Second'); await until('name'); g.board.stay(); go(); await asks; await g.quiet(); expect(g.board.me!.name).toBe('First'); await g.run(2000); expect(list()).toEqual(['First 2000']);
  });
  it('and then the first one again, without typing a code, with the best run', async () => {
    const g = await open(); await g.board.claim('Ben'); await g.run(3000); await g.board.claim('Cleo'); await g.quiet(); await g.run(500); expect(await g.board.claim('ben')).toBeNull(); await g.quiet();
    expect(g.board.me!.name).toBe('Ben'); expect(g.best.distance).toBe(3000); expect(await g.run(900)).toBe(false); expect(await g.run(3500)).toBe(true); expect(list()).toEqual(['Ben 3500', 'Cleo 500']);
    const stranger = await open(); expect(await stranger.board.claim('Ben')).toBe('This name is already taken');
  });
  it('in two windows: each run stays with the one whose it is', async () => {
    const kept: Device = new Map(), a = await open(kept); await a.run(2500); const b = await open(kept); await b.board.claim('Ben'); await b.quiet(); expect(await a.board.claim('Cleo')).toBeNull(); await a.quiet(); expect(list()).toEqual(['Ben 2500']); expect(a.best.distance).toBe(0);
    expect(await b.board.claim('Ben')).toBeNull(); await b.quiet(); await b.run(2600); expect(list()).toEqual(['Ben 2600']);
  });
  it('even as the last new name that one home may take today', async () => {
    const g = await open(); for (let i = 0; i < 19; i++) await g.board.claim(`Player${i}`); await g.quiet(); net = (path) => (path === 'name' ? 'lost' : 'on'); await g.board.claim('Last'); await g.quiet(); net = () => 'on'; expect(await g.board.claim('Last')).toBeNull(); expect(g.board.me!.name).toBe('Last'); expect(await g.board.claim('Onemore')).toContain('Too many new names');
  });
  it('under a name that was never confirmed: the owner of the code does not get their runs', async () => {
    const first = await open(); await first.board.claim('First'); await first.run(100); const code = first.board.me!.code!;
    net = () => 'off'; const g = await open(); await g.board.claim('Second'); await g.run(6000); clearTimeout((g.board as any).timer); net = () => 'on'; expect(await g.board.back('First', code)).toBeNull(); await g.quiet(); await g.wait(200e3); expect(g.best.distance).toBe(100); expect(list()).toEqual(['First 100']);
  });
});

describe('what is kept', () => {
  it('knows the place that the server names on another device', async () => {
    const a = await open(); await a.board.claim('Best'); await a.run(3000); const b = await open(); await b.board.claim('Runner'); await b.run(1000); const c = await open(); await c.board.back('Runner', b.board.me!.code!); expect(c.board.sent).toEqual({ metres: 1000, rank: 2 });
  });
  it('may not be writable: then the server is not asked without end', async () => {
    const kept: Device = new Map(), g = await open(kept); await g.board.claim('Runner'); await g.quiet(); g.board.begin(); await g.quiet(); await g.wait(100e3); kept.set('best', '2000'); vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: () => { throw new Error('full'); } });
    const { reportDistance } = await import('../src/game/settings'); reportDistance(2500); asked = []; await g.board.send(); await g.wait(60 * 60e3); expect(asked.length).toBeLessThan(100); expect(list()[0]).toMatch(/^Runner 2\d00$/);
  });
  it('survives two windows at once', async () => { const kept: Device = new Map(), a = await open(kept); await a.board.claim('Runner'); const b = await open(kept); await a.run(5000); await b.run(900); expect(JSON.parse(kept.get('best')!)).toBe(5000); expect(JSON.parse(kept.get('runs')!).map((r: any) => r.metres)).toEqual([5000, 900]); });
  it.each(['null', '0', '"x"', '{}', '[1,null]', '{"metres":"9"}', 'not json'])('may be nonsense: %s', async (bad) => {
    const g = await open(new Map(['me', 'sent', 'runs', 'best', 'pass', 'codes', 'owed'].map((k) => [k, bad]))); expect(g.board.waits).toBe(false); expect(await g.board.send()).toBeNull(); expect(await g.board.claim('Runner')).toBeNull(); await g.run(1000); expect(list()).toEqual(['Runner 1000']);
  });
  it('from the game before (a best run that never arrived) is sent', async () => {
    const old = await open(); await old.board.claim('Runner'); await old.quiet(); const g = await open(new Map([['me', old.kept.get('me')!], ['best', '5000']])); expect(g.board.waits).toBe(true); await g.board.send(); await g.wait(110e3); expect(list()).toEqual(['Runner 5000']);
  });
});
