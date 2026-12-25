import { beforeEach, describe, expect, it } from 'vitest';
import { forget, handle, home } from '../server/worker';
// @ts-expect-error plain JavaScript
import { database } from '../server/local-db.mjs';

let env: any, now = 1e12;
const ask = async (path: string, data?: unknown, ip = '1.1.1.1') => { const r = await handle(new Request(`https://x/api/${path}`, data === undefined ? {} : { method: 'POST', body: JSON.stringify(data), headers: { 'cf-connecting-ip': ip } }), env, now); return { status: r.status, ...(await r.json()) as any }; };
const join = async (name: string, ip?: string) => { const { code } = await ask('name', { name }, ip); return { name, code }; };
beforeEach(() => { env = database(':memory:'); forget(); now = 1e12; });

describe('names', () => {
  it('belong to one player only, however the letters are written', async () => {
    expect((await ask('name', { name: 'Vinul' })).status).toBe(200);
    for (const name of ['Vinul', 'vinul', 'VINUL']) expect(await ask('name', { name })).toMatchObject({ status: 409, error: 'This name is already taken' });
  });
  it('are given to one of two who ask at the same moment', async () => { const both = await Promise.all([ask('name', { name: 'Ghost' }), ask('name', { name: 'ghost' })]); expect(both.map((r) => r.status).sort()).toEqual([200, 409]); });
  it('must be short, plain and polite', async () => {
    for (const name of ['ab', 'a'.repeat(17), 'has space', '<b>hi</b>', "x'; DROP", 'émile', '_edge', 'a--b', 'F_u_c_k', 'sh1t', '', 5, null]) expect((await ask('name', { name })).status, String(name)).toBe(400);
    for (const name of ['abc', 'Run-2-Win', 'a'.repeat(16), '007_x']) expect((await ask('name', { name })).status, name).toBe(200);
  });
  it('cannot all be taken from one place', async () => {
    for (let i = 0; i < 20; i++) expect((await ask('name', { name: `player${i}` })).status).toBe(200);
    expect((await ask('name', { name: 'onemore' })).status).toBe(429); expect((await ask('name', { name: 'onemore' }, '2.2.2.2')).status).toBe(200); now += 864e5; expect((await ask('name', { name: 'nextday' })).status).toBe(200);
  });
  it('come back on another device with the code, and only with it', async () => {
    const me = await join('Runner'); expect(me.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await ask('back', { name: 'runner', code: me.code.toLowerCase().replaceAll('-', ' ') })).toMatchObject({ status: 200, name: 'Runner', metres: 0 });
    for (const x of [{ name: 'Runner', code: 'AAAA-AAAA-AAAA' }, { name: 'Runner' }, { name: 'Nobody', code: me.code }, {}]) expect((await ask('back', x)).status).toBe(403);
    expect(JSON.stringify(env.raw.prepare('SELECT * FROM players').all())).not.toContain(me.code.replaceAll('-', ''));
  });
});

describe('runs', () => {
  it('keep the best, in the right order, with the place in the world', async () => {
    const { pass } = await ask('start', {}), a = await join('Aaa'), b = await join('Bbb'), c = await join('Ccc'); now += 600e3;
    expect(await ask('run', { ...a, pass, metres: 1000, style: 5 })).toMatchObject({ metres: 1000, rank: 1 });
    expect(await ask('run', { ...b, pass, metres: 2000, style: 9 })).toMatchObject({ rank: 1 }); now++;
    expect(await ask('run', { ...c, pass, metres: 1000, style: 7 })).toMatchObject({ rank: 2 });
    expect(await ask('run', { ...b, pass, metres: 500, style: 1 })).toMatchObject({ metres: 2000, rank: 1 });
    expect((await ask('top')).top).toEqual([{ name: 'Bbb', metres: 2000, style: 9 }, { name: 'Aaa', metres: 1000, style: 5 }, { name: 'Ccc', metres: 1000, style: 7 }]);
  });
  it('that cannot be true are refused', async () => {
    const me = await join('Cheater'), { pass } = await ask('start', {}), run = (x: object) => ask('run', { ...me, pass, metres: 100, style: 0, ...x });
    expect((await run({ metres: 5000 })).status).toBe(403); now += 120e3; expect((await run({ metres: 5000 })).status).toBe(200); expect((await run({ metres: 9000 })).status).toBe(403);
    for (const x of [{ metres: -1 }, { metres: 1.5 }, { metres: '99' }, { metres: 1e9 }, { style: null }]) expect((await run(x)).status).toBe(400);
    for (const x of [{ pass: '1.abc' }, { pass: undefined }, { pass: `1${pass}` }, { code: 'AAAA' }]) expect((await run(x)).status).toBe(403);
    now += 25 * 3600e3; expect((await run({})).status).toBe(403); expect((await ask('top')).top[0].metres).toBe(5000);
  });
  it('show a hundred at most, quickly, with many thousand players', async () => {
    const put = env.raw.prepare('INSERT INTO players (name, code, metres, made, ran) VALUES (?, ?, ?, 0, 0)'); env.raw.exec('BEGIN'); for (let i = 0; i < 50000; i++) put.run(`p${i}`, 'x', (i * 7919) % 49999 + 1); env.raw.exec('COMMIT');
    const { top } = await ask('top'); expect(top).toHaveLength(100); expect(top[0].metres).toBeGreaterThanOrEqual(top[99].metres);
    expect(JSON.stringify(env.raw.prepare('EXPLAIN QUERY PLAN SELECT name FROM players WHERE metres > 0 ORDER BY metres DESC, ran LIMIT 100').all())).toContain('best');
    const me = await join('Newbie'), { pass } = await ask('start', {}); expect(await ask('run', { ...me, pass, metres: 10, style: 0 })).toMatchObject({ rank: null });
  });
});

it('answers nonsense politely', async () => {
  expect((await ask('nothing')).status).toBe(404); expect((await ask('name', { name: 'x'.repeat(900) })).status).toBe(413);
  expect((await handle(new Request('https://x/api/name', { method: 'POST', body: '{{{' }), env)).status).toBe(400); expect((await handle(new Request('https://x/api/name', { method: 'OPTIONS' }), env)).status).toBe(204);
  env.raw.exec('DROP TABLE players'); expect((await ask('top')).status).toBe(503);
});

describe('somebody with bad plans', () => {
  const post = (path: string, body: BodyInit | undefined, headers: Record<string, string> = {}, e = env) => handle(new Request(`https://x/api/${path}`, { method: 'POST', body, headers, duplex: 'half' } as RequestInit), e, now);
  it('cannot use the server from a page of their own', async () => {
    expect((await post('name', '{"name":"Victim"}', { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post('name', '{"name":"Victim"}', { origin: 'null' })).status).toBe(403);
    expect((await post('name', '{"name":"Webplayer"}', { origin: 'https://x' })).status).toBe(200);
    const r = await post('name', '{"name":"Appplayer"}', { origin: 'app://game' }); expect(r.status).toBe(200); expect(r.headers.get('access-control-allow-origin')).toBe('app://game');
  });
  it('cannot flood it with long messages, even with a lie about the length', async () => {
    expect((await post('name', 'x'.repeat(601))).status).toBe(413);
    let sent = 0; const endless = new ReadableStream({ pull(c) { sent++; c.enqueue(new Uint8Array(400).fill(32)); } });
    expect((await post('name', endless)).status).toBe(413); expect(sent).toBeLessThan(6);
  });
  it('is slowed down when asking too often', async () => {
    let n = 0; const calm = { ...env, CALM: { limit: async () => ({ success: ++n <= 40 }) } };
    for (let i = 0; i < 40; i++) expect((await post('start', '{}', {}, calm)).status).toBe(200);
    expect((await post('start', '{}', {}, calm)).status).toBe(429);
  });
  it('is one home, however many long addresses it has', async () => {
    expect(home('2001:db8:1:2:3:4:5:6')).toBe(home('2001:0DB8:1:2::99')); expect(home('2001:db8:1:3::1')).not.toBe(home('2001:db8:1:2::1')); expect(home('1.2.3.4')).toBe('1.2.3.4');
    for (let i = 0; i < 20; i++) expect((await ask('name', { name: `home${i}` }, `2001:db8:1:2::${i}`)).status).toBe(200);
    expect((await ask('name', { name: 'onemore' }, '2001:db8:1:2:ffff::1')).status).toBe(429);
  });
  it('gets nowhere with strange input', async () => {
    const me = await join('Honest'), { pass } = await ask('start', {}); now += 60e3;
    for (const b of ["x' OR 1=1 --", { $ne: null }, ['Honest'], '__proto__', '\u0000', 'Honest\n']) for (const path of ['name', 'back', 'run']) expect((await ask(path, { ...me, name: b, pass, metres: 10, style: 0 })).status, String(b)).toBeGreaterThanOrEqual(400);
    for (const p of ['', '.', 'x.y', `1e12.${pass.split('.')[1]}`, `${now - 9e8}.${pass.split('.')[1]}`, `-1.${pass.split('.')[1]}`, null, {}]) expect((await ask('run', { ...me, pass: p, metres: 500, style: 0 })).status, String(p)).toBe(403);
    for (const m of [-1, 1.5, 1e9, '100', null, NaN]) expect((await ask('run', { ...me, pass, metres: m, style: 0 })).status, String(m)).toBe(400);
    expect((await ask('top')).top).toEqual([]);
  });
});
